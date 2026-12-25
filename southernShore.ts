import * as T from 'three'
import { project, type Feature } from './geoProjection'
import { noise, random, smooth } from './geography'
import { bounds, height } from './land'

// Shared metre coordinates for the opaque shore, ocean and instanced reef.
export const beachEnd = new T.Vector2()
export function locateBeachEnd(features: Feature[]) {
  function nodes(name: string) {
    return features.flatMap((f) =>
      f.properties.name === name && f.geometry.type === 'LineString' ? f.geometry.coordinates : [],
    )
  }
  const bay = new Set(nodes('False Bay Road').map(String))
  const junction = nodes('Beach Road').find((p) => bay.has(String(p)))
  if (!junction) throw new Error('Missing Beach Road / False Bay Road junction')
  const { x, z } = project(junction)
  beachEnd.set(x, waterline(x, z))
}

// Landward edge of the mean swash, on the same triangles as the camera.
function waterline(x: number, limit: number) {
  for (let z = -245; z <= limit; z += 3) {
    if (height(x, z) < 0.32) continue
    let lo = z - 3,
      hi = z
    for (let k = 0; k < 10; k++) {
      const mid = (lo + hi) / 2
      if (height(x, mid) < 0.32) lo = mid
      else hi = mid
    }
    return hi
  }
  throw new Error('Shoreline not found at ' + x)
}

// West-facing shoreline X coordinate at a given Z (scans east from open ocean).
function westWaterline(z: number, startX: number, limitX: number): number | null {
  for (let x = startX; x <= limitX; x += 4) {
    if (height(x, z) < 0.32) continue
    let lo = x - 4,
      hi = x
    for (let k = 0; k < 10; k++) {
      const mid = (lo + hi) / 2
      if (height(mid, z) < 0.32) lo = mid
      else hi = mid
    }
    return hi
  }
  return null
}

// Keep the existing seed consumption for other features. Suppress legacy
// scatter only on the main arc and its upper beach, including the swash.
export function oldHeadlandScatter(x: number, z: number) {
  return x >= -1880 && x < beachEnd.x + 20 && z > -257 && z < 95
}
export function openBeach(x: number, z: number) {
  return x > beachEnd.x && x < 118 && z > -946 && z < beachEnd.y + 58
}

// Strict exclusion envelope protecting the main sandy bay beach & dunes
// (leaves a narrow natural feathered transition right around beachEnd.x).
function isSandyBeachZone(x: number, z: number) {
  return (x > beachEnd.x + 14 && z > -1220 && z < beachEnd.y + 62) || (x > beachEnd.x + 14 && openBeach(x, z))
}

type Slab = (x: number, z: number, r: number, h: number, d: number, yaw: number, range: number) => void

export function layReef(slab: Slab) {
  const rand = random(132907)
  const edge = beachEnd.x
  const start = -1852
  const line: number[] = []
  for (let x = start; x <= Math.ceil(edge) + 4; x += 2) line.push(waterline(x, 145))
  const at = (x: number) => {
    const i = T.MathUtils.clamp(Math.round((x - start) / 2), 2, line.length - 3)
    return 0.1 * (line[i - 2] + line[i + 2]) + 0.22 * (line[i - 1] + line[i + 1]) + 0.36 * line[i]
  }

  function blockNorth(x: number, z: number, r: number, h: number, d: number, yaw: number, maxH = 7.4) {
    const reach = Math.abs(r * Math.cos(yaw)) + Math.abs(d * Math.sin(yaw))
    // Organic feathering across the final ~36 m into the sandy beach edge (zero ruler-straight cutoff!)
    const drift = noise(x * 0.042, z * 0.042) * 14
    const feather = smooth(edge - 26, edge + 11, x + reach * 0.65 + drift)
    if (feather >= 0.995) return
    if (feather > 0.05 && rand() < feather * 0.82) return
    if (isSandyBeachZone(x + reach, z) || isSandyBeachZone(x, z)) return
    const y = height(x, z)
    if (y > maxH) return
    // Taper outcrop height & footprint smoothly as rocks become half-buried in drifting beach sand
    const hTaper = h * (1 - 0.56 * feather)
    const rTaper = r * (1 - 0.34 * feather)
    const dTaper = d * (1 - 0.34 * feather)
    slab(x, z, rTaper, hTaper, dTaper, yaw, rTaper > 1.7 ? 2150 : rTaper > 0.9 ? 680 : 280)
  }

  // 1. North-facing rocky headland (Point Road & Beach Road tapering organically into sandy beach)
  // Dense continuous Table Mountain Sandstone outcrops from offshore stacks up to coastal fynbos.
  for (let x = start; x < edge + 10; x += 2.6 + rand() * 2.1) {
    const z = at(x),
      theta = 1.16 + noise(x * 0.025, 3) * 0.38
    // Primary shoreline bedrock slab
    const size = 3.0 + rand() * 3.6
    blockNorth(x, z + (rand() - 0.5) * 4.5, size, 1.4 + rand() * 2.1, 2.2 + rand() * 2.2, theta)

    // Interlocking intertidal & upper-shore sandstone blanket reaching right up to the fynbos/road edge
    for (let j = 0; j < 7; j++) {
      const u = x + (rand() - 0.5) * 7.2
      const band = -9 + rand() * 62
      const v = at(u) + band
      const y = height(u, v)
      if (y > 6.8) continue
      const r = 1.2 + rand() ** 1.3 * 3.5
      const hScale = band > 10 ? 0.34 + rand() * 0.38 : 0.38 + rand() * 0.44
      blockNorth(u, v, r, r * hScale, r * (0.54 + rand() * 0.42), theta + (rand() - 0.5) * 0.7, 6.8)
    }

    // Tighter angular boulders filling gaps between main outcrops
    for (let j = 0; j < 2; j++) {
      const u = x + (rand() - 0.5) * 5.8
      const v = at(u) - 3 + rand() * 32
      const r = 0.65 + rand() ** 1.3 * 1.15
      blockNorth(u, v, r, r * (0.42 + rand() * 0.4), r * (0.55 + rand() * 0.38), theta + rand() * 1.6, 7.8)
    }

    // Offshore jagged reef fingers & emergent sea stacks
    if (rand() < 0.22) {
      const length = 14 + rand() ** 1.75 * 48
      for (let j = 2; j < length; j += 2.6 + rand() * 3.4) {
        const u = x - j * Math.cos(theta) * 0.55 + (rand() - 0.5) * 4.8
        const r = 1.5 + rand() * 3.8
        const taper = 1 - (0.68 * j) / length
        blockNorth(
          u,
          z - j,
          r,
          (0.85 + rand() * 1.85) * taper,
          r * (0.4 + rand() * 0.4),
          theta + (rand() - 0.5) * 0.4,
        )
      }
    }
  }

  // Organic low sandstone outcrops & half-buried boulders feathering gently into the western beach edge.
  for (let i = 0; i < 85; i++) {
    const offset = rand() * 68 - 22
    const x = edge - 10 + rand() * 20 - Math.max(0, offset) * 0.24
    const fade = smooth(edge - 14, edge + 11, x)
    if (rand() < fade * 0.65) continue
    const r = (1.1 + rand() * 2.9) * (1 - 0.42 * fade)
    blockNorth(
      x,
      beachEnd.y - offset,
      r,
      (0.85 + rand() * 1.55) * (1 - 0.62 * smooth(0, 50, offset)) * (1 - 0.48 * fade),
      r * (0.48 + rand() * 0.22),
      1.24 + rand() * 0.48,
    )
  }

  // 2. West-facing rocky coastline: Point -> Marine Drive -> South Road -> Hangklip Point
  // AND 3. Northern rocky coastline well north of the sandy bay beach (z < -1245).
  function layWestRockyCoast(
    zStart: number,
    zEnd: number,
    scanStartX: number,
    scanLimitX: number,
    seedOffset: number,
    stride = 3.2,
  ) {
    const r2 = random(132907 + seedOffset)
    const stepZ = 2
    const samples: (number | null)[] = []
    for (let z = zStart; z <= zEnd; z += stepZ) {
      samples.push(westWaterline(z, scanStartX, scanLimitX))
    }
    const shoreAt = (z: number): number | null => {
      const idx = Math.round((z - zStart) / stepZ)
      if (idx < 2 || idx >= samples.length - 2) return null
      const c = samples[idx]
      if (c === null) return null
      let sum = c * 0.36,
        w = 0.36
      for (const [d, wt] of [
        [-2, 0.1],
        [-1, 0.22],
        [1, 0.22],
        [2, 0.1],
      ] as const) {
        const s = samples[idx + d]
        if (s !== null) {
          sum += s * wt
          w += wt
        }
      }
      return sum / w
    }

    function blockWest(x: number, z: number, r: number, h: number, d: number, yaw: number, maxH = 8.4) {
      if (x <= bounds.west + 8 || x >= bounds.east - 8 || z <= bounds.north + 8 || z >= bounds.south - 8) return
      if (isSandyBeachZone(x, z)) return
      const y = height(x, z)
      if (y > maxH) return
      slab(x, z, r, h, d, yaw, r > 1.85 ? 1950 : r > 1.0 ? 540 : 220)
    }

    for (let z = zStart + 4; z < zEnd - 4; z += stride + r2() * 2.1) {
      const sx = shoreAt(z)
      if (sx === null) continue
      const strike = 0.42 + noise(z * 0.018, 11) * 0.45

      // Hero shoreline sandstone ledge right along the wave/splash contour
      const heroR = 3.2 + r2() * 3.8
      blockWest(
        sx + (r2() - 0.35) * 5.0,
        z + (r2() - 0.5) * 3.4,
        heroR,
        1.35 + r2() * 2.0,
        heroR * (0.6 + r2() * 0.36),
        strike,
      )

      // Dense interlocking rocky shore blanket extending inland across the full coastal terrace
      // right up to where coastal fynbos turf & roads begin (eliminating bare mid-shore gaps)
      for (let j = 0; j < 8; j++) {
        const vz = z + (r2() - 0.5) * 7.8
        const baseX = shoreAt(vz)
        if (baseX === null) continue
        const u = r2()
        const inland = -7 + (u < 0.55 ? (u / 0.55) * 32 : 32 + ((u - 0.55) / 0.45) * 48)
        const px = baseX + inland
        const y = height(px, vz)
        if (y > 7.2) continue
        const r = 1.45 + r2() ** 1.28 * 3.55
        const h = r * (0.38 + r2() * 0.44) * (1 - 0.32 * smooth(4.8, 7.2, y))
        blockWest(px, vz, r, h, r * (0.54 + r2() * 0.42), strike + (r2() - 0.5) * 0.85, 7.2)
      }

      // Tight angular boulders filling gaps between main outcrops
      for (let j = 0; j < 3; j++) {
        const vz = z + (r2() - 0.5) * 6.4
        const baseX = shoreAt(vz)
        if (baseX === null) continue
        const px = baseX - 4 + r2() * 58
        const y = height(px, vz)
        if (y > 6.8) continue
        const r = 0.75 + r2() ** 1.3 * 1.35
        blockWest(px, vz, r, r * (0.4 + r2() * 0.4), r * (0.56 + r2() * 0.4), strike + r2() * 1.9, 6.8)
      }

      // Protruding rocky reef fingers, coves & dark emergent offshore sea stacks
      if (r2() < 0.25) {
        const fingerLen = 14 + r2() ** 1.55 * 44
        const dirZ = (r2() - 0.5) * 0.42
        for (let d = 3; d < fingerLen; d += 2.8 + r2() * 3.6) {
          const px = sx - d + (r2() - 0.5) * 4.5
          const pz = z + d * dirZ + (r2() - 0.5) * 4.8
          const r = 1.6 + r2() * 3.8
          const taper = 1 - (0.52 * d) / fingerLen
          blockWest(
            px,
            pz,
            r,
            (1.15 + r2() * 2.1) * taper,
            r * (0.48 + r2() * 0.42),
            strike + (r2() - 0.5) * 0.5,
          )
        }
      }

      // Occasional isolated jagged offshore sea stack rising out of the surf zone
      if (r2() < 0.1) {
        const dist = 24 + r2() * 34
        const stackR = 2.2 + r2() * 2.7
        blockWest(
          sx - dist,
          z + (r2() - 0.5) * 6,
          stackR,
          1.85 + r2() * 2.1,
          stackR * (0.58 + r2() * 0.35),
          strike + r2() * 0.8,
        )
        blockWest(
          sx - dist + (r2() - 0.5) * 5.5,
          z + (r2() - 0.5) * 5.5,
          stackR * 0.62,
          1.15 + r2() * 1.2,
          stackR * 0.48,
          strike + r2() * 1.4,
        )
      }
    }
  }

  // West-facing rocky coast from the Point through Marine Drive, South Road, and Hangklip flanks
  layWestRockyCoast(-20, 2140, -2100, -880, 419, 3.2)
  // Northern rocky coastline well north of the sandy main bay beach
  layWestRockyCoast(-2180, -1260, -1180, -360, 887, 4.8)
}

export function shorePlanting(put: (x: number, z: number, h: number) => void) {
  const rand = random(851536)
  for (let k = 0; k < 10800; k++) {
    const x = -1830 + rand() * 1860,
      z = x < beachEnd.x ? -178 + rand() * 246 : -493 + rand() * 359
    const y = height(x, z)
    if (y < 2.3 || y > 8.8 || (z > beachEnd.y + 62 && x >= beachEnd.x)) continue
    const dune = x > beachEnd.x
    if (!dune && z - waterline(x, 145) > 48) continue
    if ((dune && y < 4.9) || noise(x * 0.054, z * 0.054) + rand() * 0.97 < 0.19) continue
    for (let j = 0; j < 5; j++) {
      const u = x + rand() * 6 - 3,
        v = z + rand() * 6 - 3
      if (height(u, v) > (dune ? 4.65 : 2.12)) put(u, v, (dune ? 0.43 : 0.52) + rand() * (dune ? 0.5 : 0.98))
    }
  }
}
