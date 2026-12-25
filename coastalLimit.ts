import { bounds, dem, elevationMeters, height } from '../terrain/land'

type Point = { x: number; z: number }
export const ceiling = 500
export const offshoreLimit = 50
// Use the same mean swash level as southernShore. A moving wave crest
// must never push an idle camera or allow it to creep out to sea.
export const swashLevel = 0.32

export function coastalLimit(rocks: Point[]) {
  const { width: nx, height: nz, data } = dem.image
  const sx = (2 * bounds.east) / (nx - 1),
    sz = (2 * bounds.south) / (nz - 1)
  const level = (swashLevel - elevationMeters.x) / (elevationMeters.y - elevationMeters.x)
  const edges: { x: number; z: number; dx: number; dz: number; inv: number }[] = []
  // Intersect both rendered triangles with the mean swash plane, using
  // their actual diagonal. Project onto continuous segments around coves.
  function contour(a: number, b: number, c: number) {
    const up = data[a] >= level
    if (up === data[b] >= level && up === data[c] >= level) return
    const cross = (i: number, j: number) => {
      const f = (level - data[i]) / (data[j] - data[i])
      return {
        x: bounds.west + sx * ((i % nx) + ((j % nx) - (i % nx)) * f),
        z: bounds.north + sz * (Math.floor(i / nx) + (Math.floor(j / nx) - Math.floor(i / nx)) * f),
      }
    }
    const p = up !== data[b] >= level ? cross(a, b) : cross(b, c)
    const q = up !== data[c] >= level ? cross(a, c) : cross(b, c)
    const dx = q.x - p.x,
      dz = q.z - p.z
    edges.push({ ...p, dx, dz, inv: 1 / Math.max(1e-12, dx * dx + dz * dz) })
  }
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i
      contour(k, k + 1, k + nx)
      contour(k + nx + 1, k + 1, k + nx)
    }
  function nearest(p: Point) {
    let x = 0,
      z = 0,
      best = Infinity,
      rock = false
    for (const e of edges) {
      const u = p.x - e.x,
        v = p.z - e.z
      const t = Math.min(1, Math.max(0, (u * e.dx + v * e.dz) * e.inv))
      const d = (u - e.dx * t) ** 2 + (v - e.dz * t) ** 2
      if (d < best) {
        best = d
        x = e.x + t * e.dx
        z = e.z + t * e.dz
      }
    }
    for (const r of rocks) {
      const d = (p.x - r.x) ** 2 + (p.z - r.z) ** 2
      if (d < best) {
        best = d
        x = r.x
        z = r.z
        rock = true
      }
    }
    return { x, z, distance: Math.sqrt(best), rock }
  }
  function constrain(p: Point, velocity?: Point) {
    if (height(p.x, p.z) >= swashLevel) return
    const q = nearest(p)
    if (q.distance <= offshoreLimit) return
    const nx = (p.x - q.x) / q.distance,
      nz = (p.z - q.z) / q.distance
    p.x = q.x + nx * offshoreLimit
    p.z = Math.max(bounds.north + 2, Math.min(bounds.south - 2, q.z + nz * offshoreLimit))
    if (velocity) {
      const out = Math.max(0, velocity.x * nx + velocity.z * nz)
      velocity.x -= nx * out
      velocity.z -= nz * out
    }
  }
  return { constrain, nearest }
}
