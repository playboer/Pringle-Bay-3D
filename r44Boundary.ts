import { clarenceDrive } from '../terrain/clarence'
import { project, type Feature } from '../terrain/geoProjection'
import { bounds } from '../terrain/land'

type Point = { x: number; z: number }
const cap = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

// The mapped arc is strictly increasing in both x and z inside the DEM.
// Its west and south half, closed against the original map rectangle,
// contains the village. No end caps that can be flown around.
export function r44Boundary(features: Feature[]) {
  const route = clarenceDrive(features).map(project)
  const { north, east, south, west } = bounds
  const segments: { a: Point; b: Point; u: number; v: number; length: number }[] = []
  for (let i = 1; i < route.length; i++) {
    const p = route[i - 1],
      q = route[i]
    if (q.z <= north || p.x >= east) continue
    const dx = q.x - p.x,
      dz = q.z - p.z,
      len = Math.hypot(dx, dz)
    if (dx <= 0 || dz <= 0) throw Error('Check R44 monotonicity at ' + i)
    const t0 = Math.max(0, (north - p.z) / dz),
      t1 = Math.min(1, (east - p.x) / dx)
    const at = (t: number) => ({ x: p.x + dx * t, z: p.z + dz * t })
    segments.push({ a: at(t0), b: at(t1), u: dx / len, v: dz / len, length: len * (t1 - t0) })
  }
  const first = segments[0],
    last = segments.at(-1)!
  if (Math.abs(first.a.z - north) > 0.001 || Math.abs(last.b.x - east) > 0.001)
    throw Error('Incomplete R44 crossing')
  const limit = (z: number) => {
    const s = segments.find((s) => z <= s.b.z)
    return s ? s.a.x + ((z - s.a.z) * s.u) / s.v : east
  }
  // Project the attempted step onto the nearest part of the polyline.
  // Remove only outward momentum so steering away is immediate, including
  // on the first frame after a sustained push against the road.
  function constrain(p: Point, velocity?: Point) {
    const x = cap(p.x, west + 2, east - 2),
      z = cap(p.z, north + 2, south - 2)
    if (velocity && x !== p.x) velocity.x = 0
    if (velocity && z !== p.z) velocity.z = 0
    p.x = x
    p.z = z
    if (x <= limit(z)) return
    let best = Infinity,
      edge = first
    for (const s of segments) {
      const d = cap((x - s.a.x) * s.u + (z - s.a.z) * s.v, 0, s.length)
      const px = s.a.x + s.u * d,
        pz = s.a.z + s.v * d
      const distance = (px - x) ** 2 + (pz - z) ** 2
      if (distance < best) {
        best = distance
        edge = s
        p.x = px
        p.z = pz
      }
    }
    // A vertex is shared by adjacent segments. Resolve round-off on
    // the village side, with no per-frame drift along the centreline.
    p.x = Math.min(east - 2, p.x, limit(p.z))
    p.z = Math.max(north + 2, p.z)
    if (velocity) {
      const outward = Math.max(0, velocity.x * edge.v - velocity.z * edge.u)
      velocity.x -= edge.v * outward
      velocity.z += edge.u * outward
    }
  }
  return { constrain, segments, limit }
}
export type R44Boundary = ReturnType<typeof r44Boundary>
