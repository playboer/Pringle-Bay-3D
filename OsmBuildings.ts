import * as T from 'three'
import { project, type Feature } from '../terrain/geoProjection'
import { height, getTerrainHeightAt } from '../terrain/land'
import { random } from '../terrain/geography'
import { coastalPalette as colors } from '../materials/coastalPalette'
import type { Palette } from '../materials/world'
import { plotEdges } from './plotEdges'
import { crop } from './OsmRoads'
import { setbacks } from './setbacks'
import residential from './residential.json'
import { onZandra, zandra, zandraDetails } from './zandra'
import { corridor, hangklipDetails, replacedSite } from './HangklipCorridor'
import { buffels, buffelsInfill, buffelsDetails } from './BuffelsCorridor'
import { initSideStreets, sideHomes, sideRemoved, sideDetails } from './SideStreetsCorridor'
import { anne, anneRemoved, initAnne, anneDetails } from './AnneCorridor'
import type { Place } from './shops'

// Mapped premises with additional hand-built shopfronts.
const stores: Record<string, [number, number]> = {
  'way/1426564288': [3.82, 0x363a3b],
  'way/135881653': [3.93, 0x80898a],
  'way/1426564283': [3.75, 0xf2e7d0],
  'way/1426564285': [3.47, 0x8798a2],
  'way/1426564287': [3.84, 0xdbaf7b],
}

// Keep the mapped buildings first to preserve their seeded finishes and
// frontages. The infill plan already uses metres in the DEM's coordinate frame.
function* footprints(features: Feature[]) {
  for (const { geometry: g, properties: t, id } of features) {
    if (!t.building || t.building === 'no' || g.type === 'LineString') continue
    for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
      yield { id, t, outlines: polygon.map((r) => crop(r.map(project))) }
  }
  for (const [i, ring] of residential.homes.entries()) {
    const t: Feature['properties'] = { building: 'house' }
    yield { id: 'infill/' + i, t, outlines: [ring.map(([x, z]) => ({ x, z }))] }
  }
  // The baseline plot generator requests only the mapped stock. Append
  // street surveys after all seeded designs so other streets stay fixed.
  if (residential.homes.length)
    for (const [id, plan] of Object.entries(zandra)) {
      const t: Feature['properties'] = { building: 'house', 'building:levels': '1' }
      yield {
        id,
        t,
        outlines: [
          plan.walls.map((pixel) => {
            const { x, y } = onZandra(pixel)
            return { x, z: y }
          }),
        ],
      }
    }
  if (residential.homes.length)
    for (const [id, h] of Object.entries({ ...corridor, ...buffels, ...anne, ...sideHomes })) {
      const t: Feature['properties'] = { building: 'house', 'building:levels': String(h.levels) }
      yield { id, t, outlines: [h.outline.map((p) => ({ x: p.x, z: p.y }))] }
    }
}
export type BuildingCollider = {
  ring: T.Vector2[]
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export function osmBuildings(
  scene: T.Scene,
  standard: Palette['standard'],
  features: Feature[],
  ctx: CanvasRenderingContext2D,
  place: Place,
  roads: Parameters<typeof plotEdges>[3],
  beforeInfill?: () => void,
  beforeStreetPlans?: () => void,
) {
  const lots: { x: number; z: number }[] = []
  const gardens: {id:string;ring:T.Vector2[];front:number;residential:boolean}[]=[]
  const colliders: BuildingCollider[] = []
  const floors = new Map<string, number>()
  initAnne()
  initSideStreets()
  const box = new T.BoxGeometry()
  const frame = standard('trim'),
    glass = standard('window'),
    wood = standard('timber')
  const plots = plotEdges(scene, standard, place, roads, ctx)
  let floorY = 0,
    axis = new T.Vector2(1, 0)
  let hidden = false
  const removed: string[] = []
  const retainedEntries = new Map<number, number>()
  function batch(kind: string) {
    const pitched = kind === 'roof' || kind === 'tiles'
    const positions: number[] = [],
      colors: number[] = [],
      uv: number[] = []
    const color = new T.Color()
    function triangle(a: T.Vector3, b: T.Vector3, c: T.Vector3, tint: number) {
      if (hidden) return
      color.setHex(tint)
      for (const p of [a, b, c]) {
        positions.push(p.x, p.y, p.z)
        colors.push(color.r, color.g, color.b)
        uv.push(
          pitched ? p.x * axis.x + p.z * axis.y : p.x + p.z,
          pitched ? p.z * axis.x - p.x * axis.y : p.y - floorY,
        )
      }
    }
    function finish() {
      if (!positions.length) return
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
      g.computeVertexNormals()
      const mesh = new T.Mesh(
        g,
        standard(kind, {
          color: 0xffffff,
          vertexColors: true,
          side: T.DoubleSide,
          roughness: kind === 'roof' ? 0.56 : 0.94,
          metalness: kind === 'roof' ? 0.24 : 0,
        }),
      )
      mesh.name = 'OSM ' + kind
      mesh.castShadow = mesh.receiveShadow = true
      scene.add(mesh)
    }
    return { triangle, finish }
  }
  const plaster = batch('plaster'),
    brick = batch('facebrick'),
    woodwork = batch('siding'),
    masonry = batch('stonewall'),
    metalRoofs = batch('roof'),
    tiles = batch('tiles'),
    skirts = batch('concrete')
  const panels = batch('solar')
  let streetPlans = false
  const rng = random(771),
    pick = (a: readonly number[]) => a[Math.floor(rng() * a.length)]
  for (const { id, t, outlines } of footprints(features)) {
    if (id === 'infill/0') beforeInfill?.()
    const rings = outlines.map((r) =>
      r
        .map((p) => new T.Vector2(p.x, p.z))
        .filter((p, i, a) => p.distanceToSquared(a[(i + 1) % a.length]) > 1e-8),
    )
    if (rings[0].length < 3) continue
    const [outer, ...holes] = rings.filter((r) => r.length >= 3)
    const offset = setbacks[id]
    if (offset) {
      const delta = new T.Vector2(...offset)
      for (const ring of rings) for (const p of ring) p.add(delta)
    }
    const faces = T.ShapeUtils.triangulateShape(outer, holes)
    if (!faces.length) continue
    const points = [outer, ...holes].flat()
    const center = new T.Box2().setFromPoints(outer).getCenter(new T.Vector2())
    const study = corridor[id] ?? buffels[id] ?? anne[id] ?? sideHomes[id]
    const roofs = sideHomes[id]
      ? sideHomes[id].sheet === 'tile'
        ? tiles
        : metalRoofs
      : study?.type === 'hip' && !study.has('hut') && !buffels[id]
        ? tiles
        : metalRoofs
    const plan = study ?? zandra[id]
    const walls =
      study?.finish === 'facebrick'
        ? brick
        : study?.finish === 'siding'
          ? woodwork
          : study?.finish === 'stonewall'
            ? masonry
            : plaster
    // Consume the original random choices without emitting the displaced
    // placeholder. This leaves every subsequent unrelated building unchanged.
    const replaced = id.startsWith('infill/') && replacedSite(center)
    hidden =
      replaced ||
      id === 'zandra/ivory' ||
      buffelsInfill.has(id) ||
      (!!residential.homes.length && (anneRemoved.has(id) || sideRemoved.has(id)))
    if (replaced) removed.push(id)
    if (plan && !streetPlans) {
      beforeStreetPlans?.()
      streetPlans = true
    }
    if (!plan) lots.push({ x: center.x, z: center.y })
    ctx.beginPath()
    for (const ring of [outer, ...holes]) {
      ctx.moveTo(ring[0].x, ring[0].y)
      for (const p of ring) ctx.lineTo(p.x, p.y)
      ctx.closePath()
    }
    if (hidden) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
    }
    ctx.strokeStyle = ctx.fillStyle = hidden ? '#00ff00' : '#ff0000'
    ctx.lineWidth = 3
    ctx.fill('evenodd')
    ctx.stroke()
    if (hidden) ctx.restore()
    const samples = points.flatMap((p) => [getTerrainHeightAt(p.x, p.y), height(p.x, p.y)])
    const floor = Math.max(...samples) + 0.14
    floorY = floor
    // Long façades can cross a depression between two high corners.
    let bottom = Math.min(...samples) - 1.5
    for (const ring of [outer, ...holes])
      ring.forEach((p, i) => {
        const b = ring[(i + 1) % ring.length],
          n = Math.ceil(p.distanceTo(b))
        for (let k = 1; k < n; k++) {
          const v = p.clone().lerp(b, k / n)
          bottom = Math.min(bottom, height(v.x, v.y) - 1.5)
        }
      })
    floors.set(id, floor)
    const shop = stores[id]
    const tagged = parseInt(t['building:levels'])
    const levels = tagged > 0 ? tagged : shop ? 1 : rng() < 0.25 ? 2 : 1
    const h = study?.has('station')
      ? 6.02
      : study?.has('hut')
        ? 2.65
        : study?.has('hall')
          ? 4.25
          : tagged > 0
            ? levels * 3.1
            : (shop?.[0] ?? (levels === 2 ? 5.85 + rng() * 0.35 : 3.2 + rng() * 0.58))
    const paint = plan?.plaster ?? shop?.[1] ?? pick(colors.paintOptions),
      metal = plan?.roof ?? pick(colors.roofOptions)
    const longest = outer
      .map((p, i) => p.clone().sub(outer[(i + 1) % outer.length]))
      .sort((a, b) => b.lengthSq() - a.lengthSq())[0]
    const pringle = id === 'way/1426564288'
    axis = pringle ? new T.Vector2(Math.sin(0.176), Math.cos(0.176)) : longest.clone().normalize()
    const facade = sideHomes[id]
    if (facade && (facade.has('fan') || facade.has('loft') || id === 'sidney/03' || id === 'vivian/17'))
      axis.set(Math.sin(facade.yaw), Math.cos(facade.yaw))
    const slope = new T.Vector2(-axis.y, axis.x)
    const low = Math.min(...points.map((p) => p.dot(slope)))
    const span = Math.max(...points.map((p) => p.dot(slope))) - low
    const hip = plan?.type === 'hip'
    const mono = plan ? plan.type === 'mono' : shop ? !pringle : rng() < 0.19
    const pitch = plan
      ? facade && facade.has('loft')
        ? Math.min(plan.pitch, 9 / span)
        : plan.pitch
      : pringle
        ? 0.407
        : Math.min(mono ? 0.155 : 0.38 + 0.34 * rng(), (mono ? 1.8 : 6.3) / Math.max(span, 1))
    const ridge = (p: T.Vector2) => p.dot(slope) - low - span * 0.5
    const top = (p: T.Vector2) =>
      floor + h + (hip ? 0 : pitch * (span * 0.5 + (mono ? ridge(p) : -Math.abs(ridge(p)))))
    const at = (p: T.Vector2, y: number) => new T.Vector3(p.x, y, p.y)
    const lip = (p: T.Vector2) => at(p, top(p) + 0.158)
    if (hip) {
      // Four planes, with a short ridge set back half a span at either end.
      const half = (longest.length() - span) * 0.5
      const apex = (s: number) =>
        at(center.clone().addScaledVector(axis, s * half), floor + h + 0.158 + pitch * span * 0.5)
      outer.forEach((p, i) => {
        const q = outer[(i + 1) % outer.length]
        const a = Math.sign(p.clone().sub(center).dot(axis)),
          b = Math.sign(q.clone().sub(center).dot(axis))
        roofs.triangle(lip(p), lip(q), apex(a), metal)
        if (a !== b) roofs.triangle(lip(q), apex(b), apex(a), metal)
      })
    }
    if (facade?.has('solar')) {
      for (let i = 0; i < 5; i++) {
        const panel = (a: number, b: number) => {
          const p = center
            .clone()
            .addScaledVector(axis, i * 1.1 - 2.2 + a)
            .addScaledVector(slope, b)
          return at(p, top(p) + 0.24)
        }
        const a = panel(-0.51, 0.37),
          b = panel(0.51, 0.37),
          c = panel(0.51, 2.34),
          d = panel(-0.51, 2.34)
        panels.triangle(a, b, c, 0x243142)
        panels.triangle(c, d, a, 0x243142)
      }
    }
    for (const [u, v, w, d] of plan?.panels ?? []) {
      const cols = Math.max(1, Math.round(w / 6)),
        rows = Math.max(1, Math.round(d / 9))
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const corner = (a: number, b: number) => {
            const p = onZandra([u + w * ((i + a) / cols - 0.5), v + d * ((j + b) / rows - 0.5)])
            return at(p, top(p) + 0.221)
          }
          const a = corner(0.03, 0.025),
            b = corner(0.97, 0.025),
            c = corner(0.97, 0.975),
            d1 = corner(0.03, 0.975)
          panels.triangle(a, b, c, 0x192431)
          panels.triangle(a, c, d1, 0x192431)
        }
    }
    // Clip each roof face at the ridge, retaining concave wings and courtyards.
    if (!hip)
      for (const tri of faces)
        for (const sign of mono ? [0] : [-1, 1]) {
          const clipped: T.Vector2[] = []
          for (let k = 0; k < 3; k++) {
            const a = points[tri[k]],
              b = points[tri[(k + 1) % 3]]
            const u = ridge(a) * sign,
              v = ridge(b) * sign
            if (u >= 0) clipped.push(a)
            if (u * v < 0) clipped.push(a.clone().lerp(b, u / (u - v)))
          }
          for (let j = 2; j < clipped.length; j++)
            roofs.triangle(lip(clipped[0]), lip(clipped[j - 1]), lip(clipped[j]), metal)
        }
    const trim = sideHomes[id]
      ? study.has('dark')
        ? 0x323739
        : study.has('timber')
          ? 0x704831
          : 0xe7e4dc
      : buffels[id] || anne[id]
        ? study.has('raised') || study.has('timber')
          ? 0x353a3e
          : 0xe8e6dc
        : pick([0x303a3b, 0x414443, 0xe4e2d7, 0xeee9da, 0x866142])
    const plot = Number(id.split('/')[1])
    const retained = hidden && Object.values(corridor).some((h) => h.sharedPlot === plot)
    const front = shop
      ? -1
      : study?.sharedPlot !== undefined
        ? (retainedEntries.get(study.sharedPlot) ?? -1)
        : plan
          ? plan.front
          : plots.frontage(outer, center, hidden && !retained)
    if (!hidden) {
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity
      for (const p of outer) {
        if (p.x < minX) minX = p.x
        if (p.x > maxX) maxX = p.x
        if (p.y < minZ) minZ = p.y
        if (p.y > maxZ) maxZ = p.y
      }
      colliders.push({ ring: outer, minX, maxX, minZ, maxZ })
      gardens.push({
        id,ring:outer,front,
        residential: !shop && !study?.has('station') && !study?.has('hall') && !study?.has('hut') &&
          !zandra[id]?.auxiliary && !['commercial','retail','garage','shed','church','school'].includes(t.building)
          && Math.abs(T.ShapeUtils.area(outer)) >= 35,
      })
    }
    if (retained) retainedEntries.set(plot, front)
    for (const ring of [outer, ...holes]) {
      const side = (T.ShapeUtils.isClockWise(ring) ? 1 : -1) * (ring === outer ? 1 : -1)
      const normals = ring.map((a, i) => {
        const d = ring[(i + 1) % ring.length].clone().sub(a).normalize()
        return new T.Vector2(-d.y, d.x).multiplyScalar(side)
      })
      const eaves = ring.map((a, i) => {
        const n = normals[i],
          m = n
            .clone()
            .add(normals[(i + ring.length - 1) % ring.length])
            .normalize()
        return a.clone().addScaledVector(m, 0.42 / Math.max(0.48, m.dot(n)))
      })
      ring.forEach((a, i) => {
        const next = (i + 1) % ring.length,
          b = ring[next],
          len = a.distanceTo(b),
          dir = b.clone().sub(a).normalize(),
          normal = normals[i]
        const yaw = Math.atan2(normal.x, normal.y)
        function quad(
          layer: typeof walls,
          u: T.Vector2,
          v: T.Vector2,
          lo: number,
          hi: number,
          t: number,
          r: number,
          tint: number,
        ) {
          layer.triangle(at(u, lo), at(v, hi), at(u, t), tint)
          layer.triangle(at(v, hi), at(v, r), at(u, t), tint)
        }
        quad(skirts, a, b, bottom, bottom, floor, floor, 0x7a7368)
        const along = (s: number) => a.clone().addScaledVector(dir, s)
        const part = (
          s: number,
          y: number,
          out: number,
          w: number,
          H: number,
          d: number,
          c: number,
          m = frame,
          range = 280,
        ) => {
          const p = along(s).addScaledVector(normal, out)
          if (hidden) return
          place(box, m, c, p.x, y, p.y, w, H, d, yaw, 0, range)
        }
        const end = floor + h
        const cut = (u: T.Vector2, v: T.Vector2) =>
          !hip && !mono && ridge(u) * ridge(v) < 0 ? ridge(u) / (ridge(u) - ridge(v)) : 1
        const split = cut(a, b),
          peak = a.clone().lerp(b, split)
        for (const [u, v] of split === 1
          ? [[a, b]]
          : [
              [a, peak],
              [peak, b],
            ])
          quad(walls, u, v, end, end, top(u), top(v), paint)
        const A = eaves[i],
          B = eaves[next],
          splitRoof = cut(A, B)
        const breaks = [...new Set([0, split, splitRoof, 1])].sort((a, b) => a - b)
        for (let k = 1; k < breaks.length; k++) {
          const from = breaks[k - 1],
            to = breaks[k],
            u = A.clone().lerp(B, from),
            v = A.clone().lerp(B, to)
          roofs.triangle(lip(along(len * from)), lip(along(len * to)), lip(u), metal)
          roofs.triangle(lip(along(len * to)), lip(v), lip(u), metal)
          quad(walls, u, v, top(u) - 0.034, top(v) - 0.034, top(u) + 0.158, top(v) + 0.158, trim)
        }
        if (len > 3 && Math.abs(top(a) - top(b)) < 0.15 && split === 1) {
          part(len / 2, top(a) - 0.055, 0.456, len, 0.12, 0.14, trim)
          part(0.22, (floor + top(a)) * 0.5, 0.12, 0.085, top(a) - floor + 0.24, 0.085, trim)
          part(0.22, top(a) - 0.17, 0.28, 0.094, 0.092, 0.4, trim)
        }
        if (shop || len < 2.3 || ring !== outer || (study?.has('station') && i === 2)) {
          quad(walls, a, b, floor, floor, end, end, paint)
          return
        }
        const side = sideHomes[id]
        const streetFace = (anne[id] && i === 2) || (side && i === side.front)
        const ribbon = streetFace && (study.has('high') || study.has('carport') || study.has('ribbon'))
        const n = Math.max(1, Math.floor(len / (study?.has('station') ? 2.1 : 3.46)))
        for (let level = 0; level < levels; level++)
          for (let j = 0; j < n; j++) {
            const door =
              !level &&
              i === front &&
              j === Math.floor(n * 0.5) &&
              !(side && (side.has('garage') || side.has('pair') || side.has('glass')))
            const step = len / n,
              s = (j + 0.5) * step,
              w = door
                ? 1.08
                : side &&
                    (streetFace || id === 'jally/09') &&
                    (side.has('glass') || (side.has('deck') && level))
                  ? step * 0.86
                  : ribbon && level
                    ? step * 0.89
                    : Math.min(2.26, step * (0.45 + rng() * 0.24))
            const y0 = floor + (level * h) / levels,
              y1 = y0 + h / levels
            const sill =
                y0 +
                (door
                  ? 0.03
                  : side && side.has('glass')
                    ? 0.43
                    : study?.has('station')
                      ? 4.1
                      : study?.has('hall')
                        ? 2.14
                        : study?.has('deck') && level
                          ? 0.28
                          : ribbon && level
                            ? 1.41
                            : 0.83),
              head = y0 + (study?.has('station') ? 4.93 : study?.has('hall') ? 2.69 : 2.34),
              H = head - sill,
              cy = (head + sill) / 2
            const L = along(s - w * 0.5),
              R = along(s + w * 0.5)
            function panel(u: T.Vector2, v: T.Vector2, lo: number, hi: number) {
              quad(walls, u, v, lo, lo, hi, hi, paint)
            }
            if (
              side &&
              streetFace &&
              !level &&
              (side.has('garage') || side.has('pair')) &&
              j < (side.has('pair') ? 2 : 1)
            ) {
              panel(along(j * step), along((j + 1) * step), y0, y1)
              continue
            }
            if (streetFace && study.has('carport') && !level) {
              // Deep shaded parking recess below the boarded upper floor.
              const l = along(j * step),
                r = along((j + 1) * step)
              const a = l.clone().addScaledVector(normal, -2.35),
                b = r.clone().addScaledVector(normal, -2.35)
              quad(walls, a, b, y0, y0, y1, y1, 0x312d29)
              if (!j) panel(l, a, y0, y1)
              if (j === n - 1) panel(b, r, y0, y1)
              panel(l, r, y1 - 0.26, y1)
              continue
            }
            panel(along(j * step), L, y0, y1)
            panel(R, along((j + 1) * step), y0, y1)
            panel(L, R, y0, sill)
            panel(L, R, head, y1)
            const back = L.clone().addScaledVector(normal, -0.185),
              far = R.clone().addScaledVector(normal, -0.185)
            quad(walls, back, far, sill, sill, head, head, 0x151b1c)
            for (const k of [-1, 1]) {
              part(s + k * (w / 2 - 0.032), cy, -0.065, 0.078, H + 0.09, 0.25, trim, frame, 470)
              part(s, cy + (k * H) / 2, -0.042, w + 0.15, 0.094, k === 1 ? 0.26 : 0.34, trim, frame, 470)
            }
            part(
              s,
              cy,
              -0.125,
              w - 0.09,
              H - 0.08,
              0.034,
              door ? (anne[id]?.s === 827 ? 0x624761 : 0x8c694b) : side ? 0x1d2423 : 0x52656c,
              door ? wood : glass,
              510,
            )
            if (door) {
              part(s + 0.37, cy, -0.062, 0.04, 0.34, 0.09, 0xbfa786)
              if (side) continue
              part(s, head + 0.22, 0.61, 2.4, 0.15, 1.94, trim)
              for (const k of [-1, 1]) {
                const p = along(s + k * 1.03).addScaledVector(normal, 1.35)
                const ground = height(p.x, p.y) - 0.19
                part(
                  s + k * 1.03,
                  (ground + head + 0.22) / 2,
                  1.35,
                  0.114,
                  head + 0.22 - ground,
                  0.114,
                  0x997855,
                  wood,
                )
              }
              const p = along(s).addScaledVector(normal, 1.47)
              const bottom = Math.min(height(p.x, p.y), floor) - 0.46
              part(s, (floor + bottom) / 2, 0.78, 2.38, floor - bottom, 1.57, 0x817568)
            } else {
              if (streetFace && study.has('shutters'))
                for (const k of [-1, 1]) {
                  part(s + k * (w * 0.5 + 0.23), cy, 0.06, 0.39, H, 0.085, side ? 0x99412b : 0x664938, wood)
                  for (let l = 0; l < 8; l++)
                    part(s + k * (w * 0.5 + 0.23), cy + (l - 3.5) * 0.16, 0.11, 0.38, 0.025, 0.028, 0x4b3225)
                }
              part(s, cy, -0.058, 0.048, H, 0.064, trim)
              part(s, head - 0.395, -0.047, w, 0.046, 0.057, trim)
            }
          }
      })
    }
  }
  plots.finish()
  for (const finish of [plaster, brick, woodwork, masonry]) finish.finish()
  skirts.finish()
  metalRoofs.finish()
  tiles.finish()
  const added = residential.homes.length
  const built = residential.mappedHomes + added
  const total = built + residential.openPlots
  if (added) {
    panels.finish()
    const customZandraRing = zandraDetails(scene, standard, ctx, place)
    if (customZandraRing?.length) {
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity
      for (const p of customZandraRing) {
        if (p.x < minX) minX = p.x
        if (p.x > maxX) maxX = p.x
        if (p.y < minZ) minZ = p.y
        if (p.y > maxZ) maxZ = p.y
      }
      colliders.push({ ring: customZandraRing, minX, maxX, minZ, maxZ })
    }
    hangklipDetails(scene, standard, place, floors, ctx)
    buffelsDetails(scene, standard, place, floors, ctx)
    anneDetails(scene, standard, place, floors, ctx)
    sideDetails(scene, standard, place, floors, ctx, roads)
    scene.userData.sideStreets = { removed: [...sideRemoved], structures: Object.keys(sideHomes).length }
    scene.userData.anne = { removed: [...anneRemoved], structures: Object.keys(anne).length }
    scene.userData.buffels = { removed: [...buffelsInfill], structures: Object.keys(buffels).length }
    scene.userData.hangklip = { removed, structures: Object.keys(corridor).length }
    const homes = Object.values(zandra).filter((p) => !p.auxiliary).length
    const structures = Object.keys(zandra).length
    scene.userData.housing = {
      added,
      built,
      total,
      open: residential.openPlots,
      zandra: { homes, structures },
    }
    console.info(
      `${lots.length - added} OSM buildings + ${added - removed.length - buffelsInfill.size} infill homes + ${homes} Zandra homes + ${Object.keys(corridor).length} Hangklip structures + ${Object.keys(buffels).length} Buffels structures + ${Object.keys(anne).length} Anne structures.`,
    )
  }
  return { lots, floors, added, gardens, colliders }
}
