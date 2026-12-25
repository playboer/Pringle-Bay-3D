import * as T from 'three'
import { random } from '../terrain/geography'
import { project, type Feature, type Tags } from '../terrain/geoProjection'
import { bounds, height, field } from '../terrain/land'
import type { Palette } from '../materials/world'
import { hangklipEdge } from './HangklipCorridor'
import { buffelsEdge } from './BuffelsCorridor'
import { sideStation } from './SideStreetsCorridor'
import { anneEdge } from './AnneCorridor'

export type Point = { x: number; z: number }
export type RoadSegment = { a: T.Vector2; b: T.Vector2; half: number; main: boolean; tags: Tags }
export function clip<P extends Point>(ring: P[], distance: (p: P) => number) {
  const out: P[] = []
  let a = ring.at(-1)!
  for (const b of ring) {
    const da = distance(a),
      db = distance(b)
    if (da * db < 0) {
      const t = da / (da - db)
      out.push({ ...a, x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
    }
    if (db >= 0) out.push(b)
    a = b
  }
  return out
}
export function crop(ring: Point[]) {
  for (const edge of [
    (p: Point) => p.x - bounds.west,
    (p: Point) => bounds.east - p.x,
    (p: Point) => p.z - bounds.north,
    (p: Point) => bounds.south - p.z,
  ])
    ring = clip(ring, edge)
  return ring
}
export function osmRoads(
  scene: T.Scene,
  standard: Palette['standard'],
  features: Feature[],
  ctx: CanvasRenderingContext2D,
) {
  const network: T.LineCurve3[] = []
  const shoulders: RoadSegment[] = []
  const dx = (2 * bounds.east) / (field.image.width - 1),
    dz = (2 * bounds.south) / (field.image.height - 1)
  const X = (p: Point) => (p.x - bounds.west) / dx,
    Z = (p: Point) => (p.z - bounds.north) / dz
  let count = 0
  for (const paved of [false, true]) {
    const positions: number[] = [],
      uv: number[] = [],
      indices: number[] = []
    for (const { geometry: g, properties: t } of features) {
      if (g.type !== 'LineString' || !t.highway) continue
      const main = ['primary', 'secondary', 'trunk'].includes(t.highway) || /^R\s*44$/i.test(t.ref || '')
      const town = ['Central Road', 'Peak Road', 'Pass Road', 'Crescent Road', 'Hangklip Road'].includes(
        t.name,
      )
      if ((main || town) !== paved) continue
      const half = town
        ? t.name === 'Crescent Road'
          ? 2.52
          : 3.26
        : main
          ? 3.85
          : ['path', 'footway', 'steps'].includes(t.highway)
            ? 0.9
            : t.highway === 'service'
              ? 1.85
              : t.highway === 'track'
                ? 2.25
                : 2.6
      const points = g.coordinates
        .map(project)
        .map((p) => new T.Vector2(p.x, p.z))
        .filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 0.001)
      if (points.length < 2) continue
      const normals = points.slice(1).map((p, i) => {
        const v = p.clone().sub(points[i]).normalize()
        return new T.Vector2(-v.y, v.x)
      })
      const edges = points.map((p, i) => {
        const a = normals[i - 1] ?? normals[i],
          b = normals[i] ?? a
        const m = a.clone().add(b).normalize()
        return m.multiplyScalar(half / Math.max(0.55, m.dot(b)))
      })
      ctx.beginPath()
      points.forEach((p) => ctx.lineTo(p.x, p.y))
      ctx.lineWidth = half * 2 + 2.8
      ctx.strokeStyle = '#ff0000'
      ctx.stroke()
      let visible = false
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          normal = normals[i - 1]
        if (
          Math.min(a.x, b.x) > bounds.east + 8 ||
          Math.max(a.x, b.x) < bounds.west - 8 ||
          Math.min(a.y, b.y) > bounds.south + 8 ||
          Math.max(a.y, b.y) < bounds.north - 8
        )
          continue
        const line = new T.LineCurve3(new T.Vector3(a.x, 0, a.y), new T.Vector3(b.x, 0, b.y))
        network.push(line)
        shoulders.push({ a, b, half, main: paved, tags: t })
        const steps = Math.ceil(a.distanceTo(b) / 4)
        const anneStation = !paved ? anneEdge(t['@id'], a, b) : -1
        const station =
          anneStation >= 0
            ? 2000 + anneStation
            : paved
              ? hangklipEdge(t['@id'], a, b)
              : Math.max(buffelsEdge(t['@id'], a, b), sideStation(t['@id'], a))
        const along = b.clone().sub(a).normalize(),
          length = a.distanceTo(b)
        const left = edges[i - 1].dot(along) / half,
          right = edges[i].dot(along) / half
        const edge = (s: number, side: number) => {
          const v = a
            .clone()
            .lerp(b, s)
            .addScaledVector(edges[i - 1].clone().lerp(edges[i], s), side)
          return { x: v.x, z: v.y }
        }
        // Split every strip on the DEM grid AND its diagonals. Its triangles
        // then stay parallel to the terrain even across sharp changes of slope.
        function split(poly: Point[], axis: (p: Point) => number, stage: number) {
          if (poly.length < 3) return
          const values = poly.map(axis)
          const cut = Math.floor(Math.min(...values) + 1e-7) + 1
          if (cut < Math.max(...values) - 1e-7) {
            split(
              clip(poly, (p) => axis(p) - cut),
              axis,
              stage,
            )
            split(
              clip(poly, (p) => cut - axis(p)),
              axis,
              stage,
            )
          } else if (stage < 2) split(poly, stage === 0 ? Z : (p) => X(p) + Z(p), stage + 1)
          else {
            visible = true
            const base = positions.length / 3
            for (const p of poly) {
              positions.push(p.x, height(p.x, p.z) + (paved ? 0.12 : 0.09), p.z)
              // Negative second UV encodes distance only on the studied
              // section. Shared mitres use the same station on both sides.
              const s0 = (p.x - a.x) * along.x + (p.z - a.y) * along.y
              const s1 = (p.x - a.x) * normal.x + (p.z - a.y) * normal.y
              const local = ((s0 - s1 * left) * length) / (length + s1 * (right - left))
              uv.push(s1, station < 0 ? half : -1 - station - local)
            }
            for (let j = 2; j < poly.length; j++) indices.push(base, base + j - 1, base + j)
          }
        }
        for (let k = 0; k < steps; k++) {
          const u = k / steps,
            v = (k + 1) / steps
          split(crop([edge(u, -1), edge(u, 1), edge(v, 1), edge(v, -1)]), X, 0)
        }
      }
      if (visible) count++
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    const mat = standard(paved ? 'asphalt' : 'dust', {
      roughness: 0.94,
      transparent: true,
      // Adjacent strips overlap at junctions. A feathered verge must not mask the crossing road.
      depthWrite: !paved,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: paved ? -4 : -2,
    })
    const mesh = new T.Mesh(geo, mat)
    mesh.name = paved ? 'OSM asphalt' : 'OSM gravel'
    mesh.renderOrder = paved ? 6 : 5
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  console.info(count + ' OSM highways on terrain')
  // Rebuild only when crossing a 12 m cell. Seeding per segment keeps
  // individual stones fixed as the viewing radius moves.
  const chips = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    standard('roadChip', { roughness: 0.93 }),
    9000,
  )
  chips.instanceMatrix.setUsage(T.DynamicDrawUsage)
  chips.receiveShadow = true
  chips.castShadow = true
  chips.count = 0
  scene.add(chips)
  const temp = new T.Object3D(),
    tint = new T.Color()
  let lastX = Infinity,
    lastZ = Infinity
  function updateStones(p: T.Vector3) {
    chips.visible = p.y - height(p.x, p.z) < 36
    if (!chips.visible) return
    const x = Math.round(p.x / 12) * 12,
      z = Math.round(p.z / 12) * 12
    if (x === lastX && z === lastZ) return
    lastX = x
    lastZ = z
    chips.count = 0
    shoulders.forEach(({ a, b, half, main }, index) => {
      if (
        x < Math.min(a.x, b.x) - 42 ||
        x > Math.max(a.x, b.x) + 42 ||
        z < Math.min(a.y, b.y) - 42 ||
        z > Math.max(a.y, b.y) + 42
      )
        return
      const rng = random(731 + index * 13)
      const sealed =
        !main &&
        (buffelsEdge(shoulders[index].tags['@id'], a, b) >= 0 ||
          anneEdge(shoulders[index].tags['@id'], a, b) >= 0)
      const length = a.distanceTo(b),
        nx = (a.y - b.y) / length,
        nz = (b.x - a.x) / length
      for (let j = 0; j < length * (main ? 12 : 27); j++) {
        const t = rng(),
          u = (rng() < 0.5 ? -1 : 1) * half * (main ? 0.89 + rng() * 0.1 : Math.pow(rng(), 0.33) * 0.96)
        if (sealed && Math.abs(u) < 2.41) continue
        const px = a.x + t * (b.x - a.x) + nx * u,
          pz = a.y + t * (b.y - a.y) + nz * u
        const r = (0.006 + 0.044 * rng() ** 3) * (main ? 0.67 : 1)
        const angle = 6.28 * rng(),
          tone = rng(),
          flat = 0.32 + rng() * 0.33
        if ((x - px) ** 2 + (z - pz) ** 2 > 36 ** 2 || chips.count >= chips.instanceMatrix.count) continue
        temp.position.set(px, height(px, pz) + (main ? 0.12 : 0.09), pz)
        temp.scale.set(r * 1.36, r * flat, r * 0.93)
        temp.rotation.set(0.16, angle, 0.15)
        temp.updateMatrix()
        chips.setMatrixAt(chips.count, temp.matrix)
        chips.setColorAt(
          chips.count++,
          tint.setHex(tone > 0.43 ? 0xc1ad91 : 0x797168).multiplyScalar(0.6 + tone * 0.69),
        )
      }
    })
    chips.instanceMatrix.needsUpdate = true
    if (chips.instanceColor) chips.instanceColor.needsUpdate = true
    chips.computeBoundingSphere()
  }
  return { network, updateStones, shoulders }
}
