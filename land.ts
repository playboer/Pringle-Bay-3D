import * as T from 'three'
import { asset } from '../assets'
import { loadProjection, legacyOrigin } from './geoProjection'
import { mix, smooth } from './geography'
import { refineSlopes } from './mountains'

// Unfiltered normalized samples for reconstructing each rendered triangle in water shaders.
export const dem = new T.DataTexture(null, 1, 1, T.RedFormat, T.FloatType)
export const elevationMeters = new T.Vector2()
export const field = new T.DataTexture()
// The ocean keeps optical depth in RG. Ground uses its own copy with a
// geographic beach mask in R, retaining the original B/A dune and tide data.
export const landField = new T.DataTexture()
export const surfaceUV = new T.Vector4()
export const bounds = { west: 0, east: 0, north: 0, south: 0 }
let nx: number, nz: number, sx: number, sz: number
let heights: Float32Array
let scatterBase: Float32Array
let shore: Float32Array
let coastField: Float32Array
let slopes: ReturnType<typeof refineSlopes> | undefined

// terrain.py writes one IDAT chunk with filter 0. Canvas would lose the low byte.
async function readPNG(width: number, height: number) {
  const bytes = await (await fetch(asset('terrain/pringle_bay_heightmap.png'))).arrayBuffer()
  const view = new DataView(bytes)
  if (
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(16) !== width ||
    view.getUint32(20) !== height ||
    view.getUint16(24) !== 0x1000 ||
    view.getUint32(37) !== 0x49444154
  )
    throw Error('Unexpected terrain PNG format')
  const stream = new Blob([bytes.slice(41, 41 + view.getUint32(33))])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
  const raw = new DataView(await new Response(stream).arrayBuffer())
  if (raw.byteLength !== height * (2 * width + 1)) throw Error('Incomplete terrain PNG')
  return raw
}

export async function buildField() {
  const meta = await loadProjection()
  const {
    widthMeters: w,
    depthMeters: d,
    columns,
    rows,
    minElevationMeters: min,
    maxElevationMeters: max,
  } = meta
  nx = columns
  nz = rows
  sx = w / (nx - 1)
  sz = d / (nz - 1)
  bounds.west = -w / 2
  bounds.north = -d / 2
  bounds.east = bounds.west + w
  bounds.south = bounds.north + d
  surfaceUV.set(1 / (nx * sx), 1 / (nz * sz), (0.5 - bounds.west / sx) / nx, (0.5 - bounds.north / sz) / nz)
  const raw = await readPNG(nx, nz)
  const normalized = new Float32Array(nx * nz)
  dem.image = { data: normalized, width: nx, height: nz }
  dem.needsUpdate = true
  elevationMeters.set(min, max)
  heights = new Float32Array(nx * nz)
  shore = new Float32Array(nx * nz)
  for (let j = 0, k = 0; j < nz; j++) {
    const start = j * (2 * nx + 1)
    if (raw.getUint8(start) !== 0) throw Error('Regenerate the heightmap with npm run terrain')
    for (let i = 0; i < nx; i++, k++) {
      normalized[k] = raw.getUint16(start + 1 + i * 2) / 65535
      heights[k] = min + (raw.getUint16(start + 1 + i * 2) * (max - min)) / 65535
      shore[k] = heights[k] > 0 ? 0 : 10000
    }
  }
  // Interpolate the clamped 30 m ocean cells across the southern swash.
  // The kernel stops seaward of the footpath, roads and vegetated dune.
  // Keep sea, ground and collision samples identical at every vertex.
  // Preserve the pre-interpolation distance for seeded scatter outside the bay.
  const opticalShore = shore.slice()
  distanceTransform(shore)
  const source = heights.slice()
  scatterBase = source
  for (let j = 0; j < nz; j++) {
    const z = bounds.north + j * sz
    if (z < -574 || z > -162) continue
    for (let i = 0; i < nx; i++) {
      const x = bounds.west + i * sx,
        k = j * nx + i
      // Leave two DEM cells untouched around the Susan Road footpath end.
      const clear = Math.max(smooth(-209, -224, z), smooth(-365, -386, x))
      const weight =
        smooth(-423, -397, x) *
        smooth(40, -35, x) *
        smooth(-574, -478, z) *
        smooth(-162, -184, z) *
        smooth(3.85, 2.6, source[k]) *
        clear
      if (!weight) continue
      let sum = 0,
        total = 0
      for (let v = -5; v <= 5; v++)
        for (let u = -5; u <= 5; u++) {
          const q = source[k + v * nx + u],
            w = Math.exp(-((u * sx) ** 2 + (v * sz) ** 2) / 323)
          sum += w * Math.min(q, 4.2)
          total += w
        }
      const target = Math.max(0, sum / total - 0.052)
      const toe = -177 - 0.36 * (x + 428) - 0.00108 * (x + 428) ** 2
      const ramp = Math.max(0, 0.32 + (z - toe) * 0.046)
      const arc = smooth(-260, -327, x) * smooth(3.55, 1.5, ramp)
      const h = mix(source[k], mix(target, ramp, arc), weight)
      heights[k] = h
      normalized[k] = (h - min) / (max - min)
      opticalShore[k] = h > 0 ? 0 : 10000
    }
  }
  // Recalculate shallow optical depth for the interpolated swash only.
  distanceTransform(opticalShore)
  const pixels = new Uint8Array(nx * nz * 4)
  const origin = legacyOrigin()
  for (let k = 0; k < shore.length; k++) {
    const x = bounds.west + (k % nx) * sx - origin.x,
      z = bounds.north + Math.floor(k / nx) * sz - origin.z
    const beach = smooth(-780, -490, x) * smooth(-1310, -960, z) * smooth(-100, -530, z)
    const optical = heights[k] - Math.min(45, opticalShore[k] * mix(0.16, 0.055, beach))
    const f = Math.round((optical + 64) * 100)
    pixels[4 * k] = f >> 8
    pixels[4 * k + 1] = f & 255
    pixels[4 * k + 2] = 255 * beach
    pixels[4 * k + 3] = 255 * smooth(-260, 50, x) * smooth(-1100, -810, z) * smooth(-480, -690, z)
  }
  field.image = { data: pixels, width: nx, height: nz }
  field.minFilter = field.magFilter = T.LinearFilter
  field.needsUpdate = true

  // Only open water reachable from the west along the same DEM row seeds
  // the beach. Stop at the mouth, excluding the inland lagoon and DEM pits.
  const coast = new Float32Array(heights.length).fill(1000)
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (heights[k] > 0 || bounds.west + i * sx > 24) break
      coast[k] = 0
    }
  }
  distanceTransform(coast)
  coastField = coast
  const cover = pixels.slice()
  for (let k = 0; k < coast.length; k++) cover[k * 4] = Math.round(255 * (1 - smooth(78, 138, coast[k])))
  landField.image = { data: cover, width: nx, height: nz }
  landField.minFilter = landField.magFilter = T.LinearFilter
  landField.needsUpdate = true
}

// Propagate metre distances from the supplied zero-valued seed cells.
function distanceTransform(grid: Float32Array) {
  const diagonal = Math.hypot(sx, sz)
  for (const dir of [1, -1]) {
    for (let n = 0; n < grid.length; n++) {
      const k = dir === 1 ? n : grid.length - 1 - n
      if (!grid[k]) continue
      const i = k % nx,
        prev = k - dir * nx
      if (i - dir >= 0 && i - dir < nx) grid[k] = Math.min(grid[k], grid[k - dir] + sx)
      if (prev < 0 || prev >= grid.length) continue
      grid[k] = Math.min(grid[k], grid[prev] + sz)
      for (const step of [-1, 1])
        if (i + step >= 0 && i + step < nx) grid[k] = Math.min(grid[k], grid[prev + step] + diagonal)
    }
  }
}

function sample(data: Float32Array, x: number, z: number) {
  const u = T.MathUtils.clamp((x - bounds.west) / sx, 0, nx - 1),
    v = T.MathUtils.clamp((z - bounds.north) / sz, 0, nz - 1)
  const i = Math.min(nx - 2, Math.floor(u)),
    j = Math.min(nz - 2, Math.floor(v)),
    k = j * nx + i
  return mix(mix(data[k], data[k + 1], u - i), mix(data[k + nx], data[k + nx + 1], u - i), v - j)
}
function terrainSample(x: number, z: number, linear: boolean, grid = heights) {
  const u = T.MathUtils.clamp((x - bounds.west) / sx, 0, nx - 1),
    v = T.MathUtils.clamp((z - bounds.north) / sz, 0, nz - 1)
  const i = Math.min(nx - 2, Math.floor(u)),
    j = Math.min(nz - 2, Math.floor(v))
  const k = i + nx * j,
    a = u - i,
    b = v - j
  const refined = slopes?.(i, j, a, b, linear)
  if (refined !== undefined) return refined
  const h = sample(grid, x, z)
  if (!linear || !a || !b) return h
  return h - Math.min(a * b, (1 - a) * (1 - b)) * (grid[k] + grid[k + nx + 1] - grid[k + 1] - grid[k + nx])
}
export function getTerrainHeightAt(x: number, z: number) {
  return terrainSample(x, z, false)
}
// Exact triangle height for collision and grounding.
export function height(x: number, z: number) {
  return terrainSample(x, z, true)
}
// Use unfiltered heights only to reproduce the town-wide sequence of
// random draws. Actual root positions always follow the rendered triangles.
export function scatterHeight(x: number, z: number) {
  return terrainSample(x, z, true, scatterBase)
}
export function offshoreDistance(x: number, z: number) {
  return sample(shore, x, z)
}
// Distance in metres inland from the open-ocean shoreline (0 on water/swash).
export function coastDistance(x: number, z: number) {
  return coastField ? sample(coastField, x, z) : 1000
}

export function ground(scene: T.Scene, material: T.Material) {
  const plane = new T.PlaneGeometry(sx * (nx - 1), sz * (nz - 1), nx - 1, nz - 1).rotateX(-Math.PI / 2)
  plane.translate((bounds.west + bounds.east) / 2, 0, (bounds.north + bounds.south) / 2)
  const pos = plane.attributes.position
  for (let k = 0; k < heights.length; k++) pos.setY(k, heights[k])
  slopes = refineSlopes(scene, plane, heights, elevationMeters.y)
  const mesh = new T.Mesh(plane, material)
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
  return plane
}
