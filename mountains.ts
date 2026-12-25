import * as T from 'three'
import { mix, noise, smooth } from './geography'

// Four sub-intervals in a slope cell give 1.60 x 1.93 m spacing. Flat
// ground and the coastline keep their original triangle diagonals.
const R = 4,
  stride = R + 1

function cubic(a: number, b: number, c: number, d: number, t: number) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

// terrain.py puts each original GeoTIFF centre at (4i+2, 4j+2).
// Interpolate from those samples, not the slope-limited intermediate pixels.
function smoothDEM(base: Float32Array, nx: number, nz: number) {
  const w = (nx - 1) / 4,
    h = (nz - 1) / 4
  const raw = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) raw[j * w + i] = base[(4 * j + 2) * nx + 4 * i + 2]
  const gaussian = (a: Float32Array, step: number) => {
    const b = new Float32Array(a.length)
    const side = Math.exp(-0.5 / 0.46 ** 2)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        const edge = step === 1 ? i === 0 || i === w - 1 : j === 0 || j === h - 1
        b[k] = edge ? a[k] : (a[k] + side * (a[k - step] + a[k + step])) / (1 + 2 * side)
      }
    return b
  }
  const grid = gaussian(gaussian(raw, 1), w)
  return (u: number, v: number) => {
    const x = T.MathUtils.clamp((u - 2) * 0.25, 0, w - 1),
      z = T.MathUtils.clamp((v - 2) * 0.25, 0, h - 1)
    const i = Math.floor(x),
      j = Math.floor(z)
    function row(y: number) {
      const k = T.MathUtils.clamp(y, 0, h - 1) * w
      return cubic(
        grid[k + Math.max(0, i - 1)],
        grid[k + i],
        grid[k + Math.min(w - 1, i + 1)],
        grid[k + Math.min(w - 1, i + 2)],
        x - i,
      )
    }
    return cubic(row(j - 1), row(j), row(j + 1), row(j + 2), z - j)
  }
}

function fracture(x: number, y: number, z: number) {
  // Tilt the beds independently of the intersecting, near-vertical joints.
  const warp = noise(0.014 * x, 0.017 * z)
  let u = (x + warp * 9 + y * 0.13) / 54,
    v = (z + 0.18 * x + warp * 6) / 31
  let sum = 0,
    gain = 1,
    amplitude = 1
  for (let i = 0; i < 4; i++) {
    const ridge = (1 - Math.abs(noise(u, v))) ** 2
    sum += (ridge - 0.44) * gain * amplitude
    gain = 0.33 + 0.67 * ridge
    amplitude *= 0.54
    ;[u, v] = [1.84 * u + 1.01 * v + 17, -1.01 * u + 1.84 * v - 29]
  }
  const layer = (y + 0.104 * x - 0.075 * z + 2.3 * warp) * 0.29
  return (
    10 * Math.tanh(1.85 * sum) +
    1.85 * Math.tanh(1.6 * Math.sin(layer + 0.43 * Math.sin(0.47 * layer) + 0.7 * sum))
  )
}

export function refineSlopes(scene: T.Scene, plane: T.PlaneGeometry, base: Float32Array, peak: number) {
  const { width, height: depth, widthSegments, heightSegments } = plane.parameters
  const nx = widthSegments + 1,
    nz = heightSegments + 1,
    sx = width / widthSegments,
    sz = depth / heightSegments
  const smoothHeight = smoothDEM(base, nx, nz)
  const mask = new Float32Array(base.length)
  const rock = new Float32Array(base.length)
  for (let j = 1; j < nz - 1; j++)
    for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i,
        y = base[k]
      const slope = Math.hypot(
        (base[k + 1] - base[k - 1]) / (2 * sx),
        (base[k + nx] - base[k - nx]) / (2 * sz),
      )
      const foothill = smooth(1000, 1410, Math.abs(j * sz - depth * 0.5)) * smooth(22, 63, y)
      rock[k] = Math.max(
        foothill,
        smooth(43, 105, y) * Math.max(smooth(0.11, 0.46, slope), smooth(95, 188, y)),
      )
      mask[k] = smooth(65, 131, y) * smooth(0.38, 0.61, slope)
    }
  // Continue the neighbouring material weights to the perimeter, where
  // centred slope differences are undefined. Heights stay untouched.
  for (let j = 0; j < nz; j++) {
    const k = Math.max(1, Math.min(j, nz - 2)) * nx
    rock[j * nx + nx - 1] = rock[k + nx - 2]
  }
  for (let i = 0; i < nx; i++) {
    rock[i] = rock[nx + i]
    rock[(nz - 1) * nx + i] = rock[(nz - 2) * nx + i]
  }
  // Lock the original triangles at all static roots and built surfaces.
  // The wider margin also protects plot edges, driveways and road cuts.
  function protect(x: number, z: number, r: number) {
    const i = Math.round((x + width * 0.5) / sx),
      j = Math.round((z + depth * 0.5) / sz)
    for (let b = Math.max(0, j - r); b <= Math.min(nz - 1, j + r); b++)
      for (let a = Math.max(0, i - r); a <= Math.min(nx - 1, i + r); a++) {
        const d = Math.max(Math.abs(b - j), Math.abs(a - i))
        const k = b * nx + a
        mask[k] = Math.min(mask[k], smooth(Math.min(r, 2), r + 1, d))
        if (r > 1) rock[k] = Math.min(rock[k], mix(smooth(1, 4, d), 1, smooth(85, 174, base[k])))
      }
  }
  for (const mesh of scene.children) {
    if (mesh instanceof T.InstancedMesh && mesh.name === 'Fynbos') {
      const m = mesh.instanceMatrix.array
      for (let k = 0; k < mesh.count * 16; k += 16) if (m[k + 13] > 25) protect(m[k + 12], m[k + 14], 1)
    } else if (
      mesh instanceof T.Mesh &&
      ['OSM asphalt', 'OSM gravel', 'OSM concrete', 'Gravel entrances'].includes(mesh.name)
    ) {
      const p = mesh.geometry.attributes.position
      for (let k = 0; k < p.count; k++) if (p.getY(k) > 5) protect(p.getX(k), p.getZ(k), 4)
    }
  }
  const cells = new Int32Array(base.length).fill(-1)
  let count = 0
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i
      if (mask[k] || mask[k + 1] || mask[k + nx] || mask[k + nx + 1]) cells[k] = count++ * stride * stride
    }
  const ids = new Uint32Array(count * stride * stride)
  const capacity = base.length + count * (stride * stride - 4)
  const xyz = new Float32Array(3 * capacity),
    blend = new Float32Array(capacity)
  xyz.set(plane.attributes.position.array)
  blend.set(rock)
  let size = base.length
  const idx = new Uint32Array((base.length + count * (R * R + 2 * R)) * 6)
  let n = 0
  function tri(a: number, b: number, c: number) {
    idx[n++] = a
    idx[n++] = b
    idx[n++] = c
  }
  function quad(a: number, b: number, c: number, d: number) {
    tri(a, c, b)
    tri(c, d, b)
  }
  function value(arr: Float32Array, k: number, a: number, b: number, linear = false) {
    const p = arr[k],
      q = arr[k + 1],
      r = arr[k + nx],
      s = arr[k + nx + 1]
    const h = mix(mix(p, q, a), mix(r, s, a), b)
    return linear ? h - Math.min(a * b, (1 - a) * (1 - b)) * (p + s - q - r) : h
  }
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i,
        offset = cells[k]
      if (offset < 0) continue
      for (let t = 0; t <= R; t++)
        for (let s = 0; s <= R; s++) {
          const l = offset + t * stride + s
          if (!s && i && cells[k - 1] >= 0) ids[l] = ids[cells[k - 1] + t * stride + R]
          else if (!t && j && cells[k - nx] >= 0) ids[l] = ids[cells[k - nx] + R * stride + s]
          else {
            const a = s / R,
              b = t / R,
              u = i + a,
              v = j + b
            const x = u * sx - width * 0.5,
              z = v * sz - depth * 0.5
            const id = (ids[l] = s % R || t % R ? size++ : k + a + b * nx)
            const weight = value(mask, k, a, b)
            let y = value(base, k, a, b, true)
            if (weight > 0) {
              const h = smoothHeight(u, v)
              const dx = (smoothHeight(u + 0.5, v) - smoothHeight(u - 0.5, v)) / sx
              const dz = (smoothHeight(u, v + 0.5) - smoothHeight(u, v - 0.5)) / sz
              const ny = 1 / Math.hypot(1, dx, dz)
              const relief = ny < 0.85 ? smooth(0.85, 0.68, ny) * fracture(x, h, z) : 0
              y = mix(y, h + relief, weight * smooth(peak, peak - 10, y))
            }
            xyz[3 * id] = x
            xyz[3 * id + 1] = Math.min(peak, y)
            xyz[3 * id + 2] = z
            blend[id] = value(rock, k, a, b)
          }
          if (t && s) quad(ids[l - stride - 1], ids[l - stride], ids[l - 1], ids[l])
        }
    }
  // Split neighbouring edges into the same intervals, retaining the old
  // diagonal even when two refined patches meet at a corner.
  function stitch(a: number, b: number, c: number, left: number, dl: number, right: number, dr: number) {
    if (left < 0 && right < 0) {
      tri(a, b, c)
      return
    }
    const pivot = left < 0 ? b : ids[left + dl]
    if (left >= 0) for (let t = 1; t < R; t++) tri(ids[left + t * dl], ids[left + (t + 1) * dl], c)
    if (right < 0) tri(a, pivot, c)
    else for (let t = 0; t < R; t++) tri(ids[right + t * dr], pivot, ids[right + (t + 1) * dr])
  }
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i
      if (cells[k] >= 0) continue
      const west = i ? cells[k - 1] : -1,
        north = j ? cells[k - nx] : -1,
        east = cells[k + 1],
        south = cells[k + nx]
      if (base[k] || base[k + nx] || base[k + 1])
        stitch(k, k + nx, k + 1, west < 0 ? -1 : west + R, stride, north < 0 ? -1 : north + R * stride, 1)
      if (base[k + nx + 1] || base[k + 1] || base[k + nx])
        stitch(
          k + nx + 1,
          k + 1,
          k + nx,
          east < 0 ? -1 : east + R * stride,
          -stride,
          south < 0 ? -1 : south + R,
          -1,
        )
    }
  // Record the western horizon for low sunlight beyond the camera's
  // shadow frustum. Close ridges are still shadowed by the full PCF map.
  const horizon = new Float32Array(size)
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const offset = cells[j * nx + i]
      if (offset < 0) continue
      for (let t = 0; t <= R; t++)
        for (let s = 0; s <= R; s++) {
          const id = ids[offset + t * stride + s],
            y = xyz[id * 3 + 1]
          let slope = 0
          for (let step = 5; step < i * R + s && step < 540; step = Math.ceil(step * 1.34)) {
            const u = i * R + s - step,
              col = Math.floor(u / R),
              x = u % R
            const k = j * nx + col,
              d = cells[k]
            const other = d < 0 ? value(base, k, x / R, t / R, true) : xyz[3 * ids[d + t * stride + x] + 1]
            slope = Math.max(slope, (other - y - 0.24) / ((step * sx) / R))
          }
          horizon[id] = slope
        }
    }
  plane.setAttribute('horizon', new T.BufferAttribute(horizon, 1))
  plane.deleteAttribute('uv')
  plane.deleteAttribute('normal')
  plane.setAttribute('position', new T.BufferAttribute(xyz.subarray(0, 3 * size), 3))
  plane.setAttribute('mountain', new T.BufferAttribute(blend.subarray(0, size), 1))
  plane.setIndex(new T.BufferAttribute(idx.slice(0, n), 1))
  plane.computeVertexNormals()
  return (i: number, j: number, a: number, b: number, linear: boolean) => {
    const offset = cells[j * nx + i]
    if (offset < 0) return undefined
    const s = Math.min(R - 1, Math.floor(a * R)),
      t = Math.min(R - 1, Math.floor(b * R))
    const k = offset + t * stride + s
    const p = xyz[3 * ids[k] + 1],
      q = xyz[3 * ids[k + 1] + 1],
      r = xyz[3 * ids[k + stride] + 1],
      d = xyz[3 * ids[k + stride + 1] + 1]
    a = a * R - s
    b = b * R - t
    const h = mix(mix(p, q, a), mix(r, d, a), b)
    return linear ? h - Math.min(a * b, (1 - a) * (1 - b)) * (p + d - q - r) : h
  }
}
