import * as T from 'three'
import type { R44Boundary } from '../controls/r44Boundary'
import { bounds, height } from '../terrain/land'
import { noise, mix, smooth } from '../terrain/geography'

// A render-only apron. Navigation, placement, picking and the original
// height field stop at the DEM. Each ring follows north, east, then south.
const rows = 196
const distance = (r: number) => (r <= 50 ? 6 * r : 300 + 200 * Math.expm1((r - 50) * 0.03))

export function kogelberg(boundary: R44Boundary) {
  const { east, west, south, north } = bounds
  const first = boundary.segments[0],
    last = boundary.segments.at(-1)!
  const northPass = new T.Vector4(first.a.x, north, -first.u, -first.v)
  const eastPass = new T.Vector4(east, last.b.z, last.u, last.v)
  const shelf = new T.DataTexture()
  const uniforms = {
    shelf: { value: shelf },
    mapExtent: { value: new T.Vector2(east, south) },
    northPass: { value: northPass },
    eastPass: { value: eastPass },
  }
  function pass(x: number, z: number, end: T.Vector4) {
    const along = (x - end.x) * end.z + (z - end.y) * end.w
    const lateral = (x - end.x) * end.w - (z - end.y) * end.z
    return smooth(0, 800, along) * smooth(1100, 0, Math.abs(lateral)) * smooth(3000, 1500, along)
  }
  // Broad open approaches between flanking spurs. Warp the folds across
  // successively smaller drainage scales to avoid parallel, regular ribs.
  function relief(x: number, z: number, outside: number, shore: number) {
    const land = x - shore + 16 * noise(x / 81, z / 71) + 6 * noise(x / 24, z / 26)
    if (land < -360) return -45
    const open = Math.max(pass(x, z, northPass), pass(x, z, eastPass))
    const broad = noise(x / 1230, z / 1070),
      fault = noise(x / 450 + 4, z / 540)
    const radius = Math.hypot(x * 0.92, z * 1.05) + 280 * noise(x / 850 + 9, z / 680)
    const spine = radius + 540 * broad + 185 * fault
    const crest = 1 - smooth(250, 1740, Math.abs(spine - 5060))
    const rear = smooth(5300, 7800, spine)
    let u = (x + 0.23 * z + fault * 140) / 620,
      v = (z - 0.54 * x + broad * 360) / 410
    let folds = 0,
      amp = 99
    for (let k = 0; k < 6; k++) {
      folds += amp * (0.52 - Math.abs(noise(u, v)))
      amp *= 0.54
      const a = u
      u = 1.93 * u + 0.75 * v + 7.2
      v = 1.93 * v - 0.75 * a - 3.5
    }
    // South of Hangklip the crest falls to a low rocky cape. Keep the
    // tall inland ranges behind the two mountain passes.
    const cape = smooth(south - 170, south + 330, z) * smooth(2800, 280, x)
    const hills = 79 + 54 * broad + 39 * fault + folds * 0.37
    const tall = crest * (336 + 157 * noise(x / 910, z / 780) + folds) + rear * (411 + 182 * fault + folds)
    const bulk = (hills + tall) * (1 - 0.89 * open) + open * 62
    // The northern headland descends in spurs, then rises again behind
    // the valley. Keep the coastal outlet lower than the inland folds.
    const spur = 152 * smooth(505, 0, Math.abs(x + 91 + fault * 180)) * smooth(north - 970, north, z)
    const ridge = mix(
      Math.max(18, bulk) + spur,
      Math.max(8, 22 + 13 * broad + 12 * fault + folds * 0.13),
      cape,
    )
    let y =
      land < 0
        ? Math.max(-45, land * 0.14)
        : mix(0.111 * land, ridge, smooth(0, 480 + 450 * smooth(250, 510, ridge), land))
    if (outside < 960) {
      const end = z < north ? northPass : eastPass
      const dx = x - end.x,
        dz = z - end.y
      const s = dx * end.z + dz * end.w
      const lane = Math.abs(dx * end.w - dz * end.z + 0.00028 * s * s)
      // The northern approach rises between open slopes. At the east
      // exit a shallow cutting exposes pale stone on the two verges.
      if (s > 0 && lane < 165) {
        const grade = height(end.x, end.y) + s * (end === northPass ? 0.043 : 0.027) + 4 * Math.sin(s * 0.011)
        const cut =
          end === eastPass ? 6 * smooth(11, 40, lane) * smooth(128, 44, lane) * smooth(410, 210, s) : 0
        y = mix(
          y,
          grade + cut,
          smooth(0, 52, outside) * smooth(0, 57, s) * smooth(165, 32, lane) * smooth(930, 410, s),
        )
      }
    }
    return y
  }

  function geometry(terrain: T.PlaneGeometry) {
    const { position: p, normal: n, mountain: rock, horizon: shade } = terrain.attributes
    const { widthSegments: cols, heightSegments: lines } = terrain.parameters
    const dx = (east - west) / cols
    const shoreline = (j: number) => {
      let i = 0
      while (i < cols && p.getY(i + j * (cols + 1)) <= 0) i++
      return p.getX(i - 1 + j * (cols + 1))
    }
    const northCoast = shoreline(0),
      southCoast = shoreline(lines)
    // Include all split edges of the refined cliff cells, in perimeter order.
    const rim: number[] = []
    const outerX = Math.fround(east),
      outerZ = Math.fround(south)
    const key = (i: number) =>
      p.getZ(i) === -outerZ
        ? p.getX(i) - west
        : p.getX(i) === outerX
          ? east - west + p.getZ(i) - north
          : 2 * (east - west) + south - north - (p.getX(i) - west)
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i)) === outerZ || p.getX(i) === outerX) rim.push(i)
    rim.sort((a, b) => key(a) - key(b))
    const edge = rim.filter((i, k) => !k || key(i) !== key(rim[k - 1]))
    const count = edge.length
    const xyz = new Float32Array(count * rows * 3)
    const mountain = new Float32Array(count * rows),
      horizon = new Float32Array(count * rows)
    const indices = new Uint32Array((rows - 1) * (count - 1) * 6)
    let offset = 0
    const northEnd = edge.findIndex((i) => p.getX(i) === outerX)
    const southEnd =
      count -
      1 -
      edge
        .slice()
        .reverse()
        .findIndex((i) => p.getX(i) === outerX)
    // Signed bathymetry of both flanks, packed at centimetre resolution.
    // The outer rows use the same logarithmic spacing as the mesh (shelf.glsl).
    const width = cols + 1,
      pixels = new Uint8Array(width * rows * 2 * 4)
    for (let i = 0; i <= cols; i++) {
      const z = mix(north, south, i / cols)
      const segment = boundary.segments.find((s) => z <= s.b.z)
      const q = Math.round(boundary.limit(z) * 16)
      pixels[i * 4 + 2] = q >> 8
      pixels[i * 4 + 3] = q & 255
      pixels[(width + i) * 4 + 2] = Math.round(255 * (segment?.v ?? 1))
    }
    for (let r = 0; r < rows; r++) {
      const d = distance(r)
      const drift = (seed: number) =>
        smooth(0, 170, d) *
        (136 * noise(d / 366, seed) + 40 * noise(d / 107, seed) + 11 * noise(d / 28, seed))
      const left = northCoast - 540 * smooth(0, 2600, d) + drift(4)
      const right = southCoast + 1750 * smooth(190, 1550, d) + 1040 * smooth(1200, 3300, d) + drift(7)
      for (let i = 0; i < count; i++) {
        const id = edge[i],
          k = r * count + i
        const u = p.getX(id),
          v = p.getZ(id),
          h = p.getY(id)
        const x = u + Math.max(0, u / east) * d,
          z = v + (v / south) * d
        const coast = z < 0 ? left : right
        const delta = u - (v < 0 ? northCoast : southCoast)
        // Only the unreferenced all-zero ocean cells can descend here.
        // Every exposed shore vertex and every foot of a cliff stays welded.
        const base = h === 0 && delta < -0.5 ? Math.max(-45, 0.16 * delta) : h
        const tangent = -((x - u) * n.getX(id) + (z - v) * n.getZ(id)) / Math.max(0.32, n.getY(id))
        const guide = base + tangent * Math.exp(-d / 49)
        const weight = smooth(0, 265, d)
        const y = r === 0 ? base : mix(guide, relief(x, z, d, coast), weight)
        xyz[k * 3] = x
        xyz[k * 3 + 1] = y
        xyz[k * 3 + 2] = z
        mountain[k] = mix(rock.getX(id), smooth(22, 63, y), smooth(0, 180, d))
        horizon[k] = shade.getX(id) * (1 - smooth(0, 220, d))
        if (r && i) {
          const a = k - count - 1,
            b = k - count
          if (Math.max(xyz[a * 3 + 1], xyz[b * 3 + 1], xyz[3 * k + 1], xyz[3 * k - 2]) < -9) continue
          indices[offset++] = a
          indices[offset++] = b
          indices[offset++] = k - 1
          indices[offset++] = b
          indices[offset++] = k
          indices[offset++] = k - 1
        }
      }
      // Western ridge shadowing beyond the local shadow camera, measured
      // along each horizontal flank just as on the DEM.
      for (const sign of [1, -1]) {
        const start = sign === 1 ? 0 : count - 1
        const end = sign === 1 ? northEnd : southEnd
        for (let i = start; i !== end; i += sign) {
          const k = r * count + i
          if (!mountain[k] || r === 0) continue
          let slope = 0
          for (let step = 1; step < Math.abs(i - start); step = Math.ceil(step * 1.22)) {
            const j = k - step * sign
            const dx = xyz[3 * k] - xyz[3 * j]
            if (dx > 2100) break
            if (dx > 0)
              slope = Math.max(
                slope,
                ((xyz[3 * j + 1] - xyz[3 * k + 1] - 0.24) / dx) * smooth(2100, 1040, dx),
              )
          }
          horizon[k] += slope * smooth(0, 220, d)
        }
      }
      // Sample the actual vertex rows, including the sub-sea slope. This
      // carries the optical depth and surf over the join on both coasts.
      for (const sign of [1, -1]) {
        let k = r * count + (sign === 1 ? 0 : count - 1)
        const end = r * count + (sign === 1 ? northEnd : southEnd)
        for (let i = 0; i <= cols; i++) {
          const x = west + i * dx
          while (k + sign !== end && xyz[(k + sign) * 3] < x) k += sign
          const t = T.MathUtils.clamp((x - xyz[k * 3]) / (xyz[(k + sign) * 3] - xyz[k * 3]), 0, 1)
          const y = mix(xyz[k * 3 + 1], xyz[(k + sign) * 3 + 1], t)
          const q = Math.round(T.MathUtils.clamp((y + 64) * 100, 0, 65535))
          const index = 4 * ((r + (sign === 1 ? 0 : rows)) * width + i)
          pixels[index] = q >> 8
          pixels[index + 1] = q & 255
        }
      }
    }
    shelf.image = { data: pixels, width, height: rows * 2 }
    shelf.magFilter = shelf.minFilter = T.LinearFilter
    shelf.needsUpdate = true
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(xyz, 3))
    g.setAttribute('mountain', new T.BufferAttribute(mountain, 1))
    g.setAttribute('horizon', new T.BufferAttribute(horizon, 1))
    g.setIndex(new T.BufferAttribute(indices.slice(0, offset), 1))
    g.computeVertexNormals()
    const normal = g.attributes.normal
    for (let i = 0; i < count; i++) {
      const id = edge[i]
      if (n.getY(id) > 0) normal.setXYZ(i, n.getX(id), n.getY(id), n.getZ(id))
    }
    return g
  }
  return { geometry, uniforms }
}
