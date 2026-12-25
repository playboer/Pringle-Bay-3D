import * as T from 'three'
import { noise, random, smooth } from './geography'
import { project, type Feature } from './geoProjection'
import { getTerrainHeightAt } from './land'
import trace from '../village/buffels-trace.json'

// A metre per texel resolves the narrow river independently of the DEM.
// R = distance to centre in quarter metres, G = channel half-width in
// sixteenths, B = inland landscape, A = rocky side of the valley.
const west = 64,
  north = -2208,
  width = 1472,
  depth = 1792
export const riverUV = new T.Vector4(1 / width, 1 / depth, -west / width, -north / depth)
const riverWays = new Set(['way/122625405', 'way/222186890', 'way/222186891'])

function roadZ(x: number) {
  const path = trace.nodes
  if (x >= path[0][0]) return path[0][1]
  for (let k = 1; k < path.length; k++) {
    const [u, v] = path[k - 1],
      [a, b] = path[k]
    if (x >= a) return v + ((b - v) * (x - u)) / (a - u)
  }
  return path.at(-1)![1]
}

export function buffelsValley(features: Feature[]) {
  const pixels = new Uint8Array(width * depth * 4)
  const index = (x: number, z: number) => 4 * ((Math.floor(z) - north) * width + Math.floor(x) - west)
  for (let x = west; x < west + width; x++) {
    const road = Math.min(roadZ(x), -901 + smooth(227, 507, x) * 300)
    const sides = smooth(110, 247, x) * smooth(1490, 1230, x)
    for (let z = north; z < north + depth; z++) {
      const k = index(x, z)
      const land = sides * smooth(2.7, 9.5, road - z) * smooth(-2180, -1740, z)
      // Rocky exposure trends north-west above the inside bends.
      const shoulder = -958 + 0.19 * (780 - x) + 65 * noise(x * 0.006, z * 0.005)
      pixels[k] = 255
      pixels[k + 2] = Math.round(255 * land)
      pixels[k + 3] = Math.round(255 * smooth(-104, 128, shoulder - z) * smooth(1200, 940, x))
    }
  }
  for (const f of features) {
    if (!riverWays.has(f.id) || f.properties.waterway !== 'river' || f.geometry.type !== 'LineString')
      continue
    // Interpolate through every OSM vertex. Bound lateral deviation
    // between fixes so a tight bend cannot cut through its own bank.
    const points = f.geometry.coordinates.map(project).map((p) => new T.Vector3(p.x, 0, p.z))
    const curve = new T.CatmullRomCurve3(points)
    const line = [points[0]]
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 4))
      for (let j = 1; j < steps; j++) {
        const chord = a.clone().lerp(b, j / steps)
        const deviation = curve.getPoint((i - 1 + j / steps) / (points.length - 1)).sub(chord)
        line.push(chord.add(deviation.clampLength(0, 1.6)))
      }
      line.push(b)
    }
    for (let j = 1; j < line.length; j++) {
      const a = line[j - 1],
        b = line[j],
        dx = b.x - a.x,
        dz = b.z - a.z,
        len2 = dx * dx + dz * dz
      if (!len2) continue
      const x0 = Math.max(west, Math.floor(Math.min(a.x, b.x)) - 65)
      const x1 = Math.min(west + width, Math.ceil(Math.max(a.x, b.x)) + 65)
      const z0 = Math.max(north, Math.floor(Math.min(a.z, b.z)) - 65)
      const z1 = Math.min(north + depth, Math.ceil(Math.max(a.z, b.z)) + 65)
      for (let z = z0; z < z1; z++)
        for (let x = x0; x < x1; x++) {
          const u = x + 0.5 - a.x,
            v = z + 0.5 - a.z,
            t = T.MathUtils.clamp((u * dx + v * dz) / len2, 0, 1)
          const distance = Math.hypot(u - dx * t, v - dz * t),
            k = index(x, z)
          if (distance * 4 >= pixels[k]) continue
          // OSM supplies the centreline. Width is estimated from the
          // satellite reference, broadening west towards the estuary.
          const radius =
            2.57 +
            0.24 * smooth(1040, 730, x) +
            6.88 * smooth(528, 239, x) +
            0.94 * noise(x * 0.041, z * 0.041) +
            0.63 * noise(x * 0.011, z * 0.011) +
            0.43 * noise(x * 0.19, z * 0.19)
          pixels[k] = Math.round(distance * 4)
          pixels[k + 1] = Math.round(Math.max(1.82, radius) * 16)
        }
    }
  }
  const map = new T.DataTexture(pixels, width, depth)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true

  function bank(x: number, z: number) {
    if (x < west || x >= west + width || z < north || z >= north + depth) return Infinity
    const k = index(x, z)
    if (pixels[k + 2] < 30) return Infinity
    return pixels[k] * 0.25 - pixels[k + 1] / 16
  }
  function shadePlant(x: number, z: number, tint: number) {
    const d = bank(x, z)
    if (d === Infinity) return tint
    if (d < 1.1) return 0
    const factor = pixels[index(x, z) + 2] / 255
    const green = d < 19
    const c = (channel: number, loss: number) => Math.floor((channel & 255) * (1 - factor * loss))
    return (
      (c(tint >> 16, green ? 0.31 : 0.14) << 16) |
      (c(tint >> 8, green ? 0.11 : 0.054) << 8) |
      c(tint, green ? 0.39 : 0.23)
    )
  }

  function plant(put: (x: number, z: number, w: number, h: number, tint: number) => void) {
    const rand = random(87683)
    for (let i = 0; i < 18500; i++) {
      const cx = 139 + rand() * 1190,
        cz = -1530 + rand() * 965
      const patch = noise(cx * 0.017, cz * 0.017) + 0.38 * noise(cx * 0.058, cz * 0.058)
      if (patch < -0.28) continue
      for (let j = 0; j < 7; j++) {
        const x = cx + rand() * 12 - 6,
          z = cz + rand() * 12 - 6,
          d = bank(x, z)
        if (d < 1.25 || d === Infinity) continue
        const k = index(x, z),
          skirt = pixels[k + 3] / 255
        if (rand() > (pixels[k + 2] / 255) * (0.49 + 0.48 * patch) * (1 - 0.76 * skirt)) continue
        const y = getTerrainHeightAt(x, z)
        if (y < 0.6 || y > 51) continue
        const h = (0.51 + rand() ** 1.6 * 1.56) * (1 - 0.33 * skirt)
        put(x, z, h * (1.64 + rand() * 0.68), h, [0x6d7548, 0x727955, 0x786d58, 0x636d4c][i % 4])
      }
    }
    // The same distance field keeps root positions outside the open
    // channel. Narrow grass sprays form reed beds inside taller thickets.
    for (let z = north; z < -605; z++)
      for (let x = 129; x < 1260; x++) {
        const d = bank(x, z)
        if (d < 0.52 || d > 31 || d === Infinity) continue
        const patch = noise(x * 0.041, z * 0.041) + 0.48 * noise(x * 0.17, z * 0.17)
        const reeds = d < 3.5
        const density = reeds
          ? 0.51
          : (0.31 + 0.51 * patch) * smooth(25, 2, d) * (0.51 + 0.59 * smooth(624, 1000, x))
        if (rand() > (density * pixels[index(x, z) + 2]) / 255 || getTerrainHeightAt(x, z) < 0.6) continue
        const h = reeds ? 0.58 + rand() * 0.86 : 1.02 + rand() * 1.62 + patch * 0.48
        put(
          x + rand(),
          z + rand(),
          h * (reeds ? 0.53 : 1.57),
          h,
          reeds ? 0x728447 : [0x4c7341, 0x456c45, 0x5f794f][x % 3],
        )
      }
  }
  return { map, bank, shadePlant, plant }
}
