import type { BuildingCollider } from '../village/OsmBuildings'
import type { RoadSegment } from '../village/OsmRoads'

type Point2 = { x: number; z: number }

const BUILDING_CELL = 24
const ROAD_CELL = 32
const PADDING = 0.68

function cellKey(cx: number, cz: number) {
  return (cx + 32768) * 65536 + (cz + 32768)
}

function pointInRing(x: number, z: number, ring: BuildingCollider['ring']) {
  let inside = false
  const n = ring.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i].x,
      zi = ring[i].y
    const xj = ring[j].x,
      zj = ring[j].y
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function polygonSignedArea(ring: BuildingCollider['ring']) {
  let sum = 0
  const n = ring.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    sum += (ring[j].x - ring[i].x) * (ring[j].y + ring[i].y)
  }
  return sum
}

type IndexedBuilding = BuildingCollider & {
  outwardSign: number
}

export function createSurfaceAndCollision(colliders: BuildingCollider[] = [], roads: RoadSegment[] = []) {
  const buildingGrid = new Map<number, IndexedBuilding[]>()
  for (const b of colliders) {
    if (b.ring.length < 3) continue
    const indexed: IndexedBuilding = {
      ...b,
      outwardSign: polygonSignedArea(b.ring) >= 0 ? 1 : -1,
    }
    const minCx = Math.floor((b.minX - PADDING) / BUILDING_CELL)
    const maxCx = Math.floor((b.maxX + PADDING) / BUILDING_CELL)
    const minCz = Math.floor((b.minZ - PADDING) / BUILDING_CELL)
    const maxCz = Math.floor((b.maxZ + PADDING) / BUILDING_CELL)
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cellKey(cx, cz)
        let bucket = buildingGrid.get(key)
        if (!bucket) buildingGrid.set(key, (bucket = []))
        bucket.push(indexed)
      }
    }
  }

  const roadGrid = new Map<number, RoadSegment[]>()
  for (const seg of roads) {
    const pad = seg.half + 0.35
    const minCx = Math.floor((Math.min(seg.a.x, seg.b.x) - pad) / ROAD_CELL)
    const maxCx = Math.floor((Math.max(seg.a.x, seg.b.x) + pad) / ROAD_CELL)
    const minCz = Math.floor((Math.min(seg.a.y, seg.b.y) - pad) / ROAD_CELL)
    const maxCz = Math.floor((Math.max(seg.a.y, seg.b.y) + pad) / ROAD_CELL)
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cellKey(cx, cz)
        let bucket = roadGrid.get(key)
        if (!bucket) roadGrid.set(key, (bucket = []))
        bucket.push(seg)
      }
    }
  }

  // Zero-allocation per-frame road deck offset lookup matching OsmRoads.ts (0.12 m asphalt, 0.09 m gravel).
  function roadSurfaceOffset(x: number, z: number) {
    const bucket = roadGrid.get(cellKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL)))
    if (!bucket) return 0
    let offset = 0
    for (let i = 0; i < bucket.length; i++) {
      const seg = bucket[i]
      const ax = seg.a.x,
        az = seg.a.y
      const dx = seg.b.x - ax,
        dz = seg.b.y - az
      const len2 = dx * dx + dz * dz
      if (len2 < 1e-8) continue
      let t = ((x - ax) * dx + (z - az) * dz) / len2
      if (t < 0) t = 0
      else if (t > 1) t = 1
      const px = ax + dx * t - x
      const pz = az + dz * t - z
      const limit = seg.half + 0.15
      if (px * px + pz * pz <= limit * limit) {
        const h = seg.main ? 0.12 : 0.09
        if (h > offset) offset = h
      }
    }
    return offset
  }

  // Lightweight 2D horizontal polygon push-out with tangential sliding along building facades.
  function resolveBuildings(pos: Point2, vel?: Point2) {
    if (!buildingGrid.size) return
    const pad2 = PADDING * PADDING
    for (let pass = 0; pass < 2; pass++) {
      const bucket = buildingGrid.get(cellKey(Math.floor(pos.x / BUILDING_CELL), Math.floor(pos.z / BUILDING_CELL)))
      if (!bucket) return
      let hit = false
      for (let k = 0; k < bucket.length; k++) {
        const b = bucket[k]
        if (
          pos.x < b.minX - PADDING ||
          pos.x > b.maxX + PADDING ||
          pos.z < b.minZ - PADDING ||
          pos.z > b.maxZ + PADDING
        )
          continue
        const ring = b.ring
        const n = ring.length
        let bestD2 = Infinity
        let bestCx = pos.x
        let bestCz = pos.z
        let bestEdgeDx = 1
        let bestEdgeDz = 0
        for (let i = 0; i < n; i++) {
          const a = ring[i]
          const c = ring[(i + 1) % n]
          const ex = c.x - a.x
          const ez = c.y - a.y
          const len2 = ex * ex + ez * ez
          if (len2 < 1e-10) continue
          let t = ((pos.x - a.x) * ex + (pos.z - a.y) * ez) / len2
          if (t < 0) t = 0
          else if (t > 1) t = 1
          const cx = a.x + ex * t
          const cz = a.y + ez * t
          const dx = pos.x - cx
          const dz = pos.z - cz
          const d2 = dx * dx + dz * dz
          if (d2 < bestD2) {
            bestD2 = d2
            bestCx = cx
            bestCz = cz
            bestEdgeDx = ex
            bestEdgeDz = ez
          }
        }
        const inside = pointInRing(pos.x, pos.z, ring)
        if (!inside && bestD2 >= pad2) continue
        let nx = 0
        let nz = 0
        const d = Math.sqrt(bestD2)
        if (d > 1e-5) {
          const sign = inside ? -1 : 1
          nx = (sign * (pos.x - bestCx)) / d
          nz = (sign * (pos.z - bestCz)) / d
        } else {
          const elen = Math.hypot(bestEdgeDx, bestEdgeDz) || 1
          nx = (-bestEdgeDz / elen) * b.outwardSign
          nz = (bestEdgeDx / elen) * b.outwardSign
        }
        pos.x = bestCx + nx * PADDING
        pos.z = bestCz + nz * PADDING
        if (vel) {
          const into = vel.x * nx + vel.z * nz
          if (into < 0) {
            vel.x -= nx * into
            vel.z -= nz * into
          }
        }
        hit = true
      }
      if (!hit) break
    }
  }

  return { roadSurfaceOffset, resolveBuildings }
}
