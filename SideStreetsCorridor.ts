import * as T from 'three'
import { project } from '../terrain/geoProjection'
import type { Palette } from '../materials/world'
import { height, getTerrainHeightAt } from '../terrain/land'
import { random } from '../terrain/geography'
import type { Place } from './shops'
import type { RoadSegment } from './OsmRoads'
import { setbacks } from './setbacks'
import { aprons } from './AnneCorridor'
import { plots, type RecordRow } from './sidePlots'
import vivian from './vivian-trace.json'
import susan from './susan-trace.json'
import jally from './jally-trace.json'
import sidney from './sidney-trace.json'

const traces: Record<string, typeof vivian> = { vivian, susan, jally, sidney }
const paths = Object.entries(traces).map(([name, t], index) => {
  const pts = t.nodes.map(([x, z]) => new T.Vector2(x, z))
  const along = [0]
  const dirs = pts.slice(1).map((v, i) => {
    const d = v.clone().sub(pts[i])
    along.push(along[i] + d.length())
    return d.normalize()
  })
  const at = (s: number) => {
    let k = 0
    while (k + 1 < dirs.length && along[k + 1] < s) k++
    return pts[k].clone().addScaledVector(dirs[k], s - along[k])
  }
  const tangent = (s: number) =>
    at(s + 5)
      .sub(at(s - 5))
      .normalize()
  const point = (s: number, d = 0) => {
    const u = tangent(s)
    return at(s).addScaledVector(new T.Vector2(-u.y, u.x), d)
  }
  return { name, index, t, pts, along, tangent, point }
})
export function sideView(hash: string) {
  const path = paths.find((p) => '#' + p.name === hash)
  if (!path) return
  const s = [42, 64, 29, 9][path.index]
  const p = path.point(s),
    q = path.point(s + 23)
  return [p.x, p.y, 1.79, q.x, q.y, height(q.x, q.y) + 2.32]
}
export function sideStation(id: string, a: T.Vector2) {
  const path = paths.find((p) => p.t.ways.includes(id))
  if (!path) return -1
  const i = path.pts.findIndex((p) => p.distanceToSquared(a) < 1e-5)
  return i < 0 ? -1 : 4000 + 1000 * path.index + path.along[i]
}
const shift = (p: T.Vector2, yaw: number, x: number, z: number) =>
  p.clone().add(new T.Vector2(x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)))
const colors: Record<string, number> = {
  ivory: 0xe7e3d9,
  white: 0xf0eee5,
  cream: 0xe2d4ba,
  mist: 0xbac0bf,
  taupe: 0xc5b6a1,
  tan: 0xcba884,
  butter: 0xe0cb91,
  sage: 0xb1b7a6,
  ochre: 0x976f50,
  brick: 0xa47960,
  stone: 0xe1c9a6,
  timber: 0x896350,
  blue: 0x768692,
  charcoal: 0x424854,
  zinc: 0xa1a7a6,
  silver: 0xc4c7c5,
  grey: 0x72777a,
  coal: 0x454950,
  green: 0x669377,
  tile: 0xaa6650,
  rust: 0x90493e,
}
const pitches: Record<string, number> = { gable: 0.44, steep: 1.04, mono: 0.128, flat: 0, hip: 0.35 }
export const sideRemoved = new Set(
  [44, 303, 211, 299, 324, 123, 264, 136, 230, 153, 204, 189, 218, 176, 164, 308].map((i) => 'infill/' + i),
)
// Adjust only inferred plans where plots narrow on the inside of a bend.
const fit: Record<string, number[]> = {
  'vivian/01': [4, -1],
  'vivian/04': [4, -2],
  'vivian/11': [2, -2],
  'vivian/28': [2, 0],
  'vivian/30': [-1, 0],
  'susan/02': [-2, 2],
  'susan/04': [3, -1, 0, 0.92],
  'susan/05': [-2, 1, 0, 0.9],
  'susan/17': [4, 0, 0, 0.9],
  'susan/18': [0, -2, 0, 0.93],
  'susan/23': [0, -3],
  'jally/01': [2, 1, 0, 0.9],
}
function model(path: (typeof paths)[number], row: RecordRow, id: string) {
  const [s, d, width, depth, levels, tone, top, flags, fence, drive, index, turn = 0] = row
  const [sheet, profile] = top.split(' ')
  const has = (f: string) => flags.split(' ').includes(f)
  const finish =
    tone === 'brick'
      ? 'facebrick'
      : tone === 'stone'
        ? 'stonewall'
        : ['mist', 'timber', 'blue', 'charcoal'].includes(tone)
          ? 'siding'
          : 'plaster'
  const type = profile === 'steep' ? 'gable' : profile
  const [dx = 0, dz = 0, angle = 0, scale = 1] = fit[id] ?? []
  const v = path.tangent(s)
  let yaw = Math.atan2(-v.y, v.x) + (d > 0 ? Math.PI : 0) + turn + angle
  let w = width * scale,
    deep = depth * scale
  const center = path.point(s, d).add(new T.Vector2(dx, dz))
  let middle = shift(center, yaw, 0, deep * 0.5)
  let front = 2
  const survey = index ? path.t.buildings[index - 1] : undefined
  const outline = survey
    ? survey.ring.slice(0, -1).map(([lon, lat]) => {
        const p = project([lon, lat]),
          [a, b] = setbacks[survey.id] ?? [0, 0]
        return new T.Vector2(p.x + a + dx, p.z + b + dz)
      })
    : [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => shift(center, yaw, (i * w) / 2, (j * deep) / 2))
  if (survey) {
    if (survey.owner !== path.name || sideRemoved.has(survey.id))
      throw Error('Duplicate footprint ' + survey.id)
    sideRemoved.add(survey.id)
    const road = path.point(s)
    const sides = outline.map((a, i) => {
      const b = outline[(i + 1) % outline.length],
        mid = a.clone().lerp(b, 0.5)
      return { i, mid, a, b, score: mid.distanceTo(road) + Math.max(0, 6 - a.distanceTo(b)) * 1.8 }
    })
    const face = sides.sort((a, b) => a.score - b.score)[0]
    front = face.i
    middle = face.mid
    yaw = Math.atan2(face.a.y - face.b.y, face.b.x - face.a.x)
    if (shift(middle, yaw, 0, 1).distanceTo(road) > middle.distanceTo(road)) yaw += Math.PI
    w = face.a.distanceTo(face.b)
    deep = Math.abs(
      outline.reduce(
        (m, p) => Math.max(m, Math.abs((p.x - middle.x) * Math.sin(yaw) + (p.y - middle.y) * Math.cos(yaw))),
        0,
      ),
    )
  }
  const local = (x: number, z: number) => shift(middle, yaw, x, z)
  return {
    s,
    d,
    w,
    deep,
    yaw,
    path,
    local,
    levels,
    type,
    pitch: pitches[profile],
    plaster: colors[tone],
    roof: colors[sheet],
    sheet,
    finish,
    outline,
    has,
    drive,
    fence,
    front,
    sharedPlot: undefined,
    panels: undefined,
    source: survey?.id,
  }
}
export const sideHomes: Record<string, ReturnType<typeof model>> = {}
export function initSideStreets() {
  if (Object.keys(sideHomes).length) return
  for (const path of paths)
    plots[path.name].forEach((row, i) => {
      const id = path.name + '/' + String(i + 1).padStart(2, '0')
      sideHomes[id] = model(path, row, id)
    })
  for (const path of paths)
    for (const b of path.t.buildings)
      if (b.owner in traces && !sideRemoved.has(b.id)) throw Error('Missing footprint ' + b.id)
}

export function sideDetails(
  scene: T.Scene,
  standard: Palette['standard'],
  place: Place,
  floors: Map<string, number>,
  ctx: CanvasRenderingContext2D,
  roads: Omit<RoadSegment, 'tags'>[],
) {
  const box = new T.BoxGeometry(),
    foot = new T.BoxGeometry()
  foot.name = 'Plot support'
  const trim = standard('trim'),
    wood = standard('timber'),
    rock = standard('stonewall'),
    plaster = standard('plaster'),
    brick = standard('facebrick'),
    sheet = standard('roof'),
    pane = standard('window')
  const deck = aprons(scene, standard, ctx)
  const nearby = roads.filter((r) => r.a.x > -480 && r.a.x < 300 && r.a.y > -500 && r.a.y < 230)
  const clear = (p: T.Vector2, margin: number) =>
    nearby.every(({ a, b, half }) => {
      const dx = b.x - a.x,
        dz = b.y - a.y,
        u = p.x - a.x,
        v = p.y - a.y
      const t = T.MathUtils.clamp((dx * u + dz * v) / (dx * dx + dz * dz), 0, 1)
      return (u - dx * t) ** 2 + (v - dz * t) ** 2 > (half + margin) ** 2
    })
  const grade = (p: T.Vector2) => height(p.x, p.y)
  const part = (
    p: T.Vector2,
    y: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    c: number,
    m = trim,
    roll = 0,
    g = box,
  ) => place(g, m, c, p.x, y, p.y, w, h, d, yaw, roll, 540)
  function pillar(p: T.Vector2, top: number, w: number, d: number, yaw: number, c: number, m = wood) {
    let base = grade(p)
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const a = shift(p, yaw, (w * i) / 2, (d * j) / 2)
        base = Math.min(base, grade(a), getTerrainHeightAt(a.x, a.y))
      }
    base -= 0.31
    part(p, (base + top) / 2, w, top - base, d, yaw, c, m, 0, foot)
  }
  function beam(a: T.Vector2, b: T.Vector2, y: number, y2: number, w: number, c: number, m = wood) {
    const len = a.distanceTo(b)
    part(
      a.clone().lerp(b, 0.5),
      (y + y2) / 2,
      Math.hypot(len, y - y2),
      w,
      w,
      Math.atan2(a.y - b.y, b.x - a.x),
      c,
      m,
      Math.atan2(y2 - y, len),
    )
  }
  const dark = 0x373c3c,
    white = 0xe6e5db
  for (const [id, h] of Object.entries(sideHomes)) {
    const { local, w, yaw, levels, has, s, d, path, drive, fence } = h
    const floor = floors.get(id)!
    const sign = Math.sign(d)
    const frame = has('timber') ? 0x724933 : has('dark') ? dark : white
    function face(
      x: number,
      z: number,
      y: number,
      width: number,
      H: number,
      D: number,
      c: number,
      m = trim,
      roll = 0,
    ) {
      part(local(x, z), floor + y, width, H, D, yaw, c, m, roll)
    }
    const bays = Math.max(1, Math.floor(w / 3.46)),
      step = w / bays
    const doors = has('pair') ? Math.min(2, bays) : has('garage') ? 1 : 0
    const garageWidth = Math.min(step - 0.34, doors === 2 ? 3.05 : 3.58)
    const gx = doors ? (w - doors * step) / 2 : 0
    for (let i = 0; i < doors; i++) {
      const x = w / 2 - (i + 0.5) * step
      const color = has('timber') ? 0x724635 : has('green') ? 0x327569 : has('dark') ? dark : 0xc3c2ba
      face(x, 0.08, 1.25, garageWidth + 0.19, 2.52, 0.22, frame)
      face(x, 0.195, 1.21, garageWidth, 2.42, 0.036, 0x262829)
      for (let k = 0; k < 10; k++)
        face(x, 0.228, 0.12 + 0.24 * k, garageWidth - 0.06, 0.222, 0.068, color, wood)
      face(x, 0.21, 2.69, 0.35, 0.09, 0.16, dark)
    }
    if (has('roofrail') && doors) {
      // Stepped garage wings, projecting entry and deep lintels.
      const wing = step * doors + 0.32
      for (const x of [gx - wing * 0.5, gx + wing * 0.5]) {
        pillar(local(x, 1.28), floor + 2.98, 0.32, 2.86, yaw, h.plaster, plaster)
      }
      face(gx, 1.38, 2.89, wing + 0.32, 0.35, 2.88, h.plaster, plaster)
      face(gx, 1.38, 3.13, wing + 0.5, 0.14, 3.03, 0x766651)
      const x = -w * 0.25
      pillar(local(x, 1.23), floor + 3.22, w * 0.48, 2.59, yaw, h.plaster, plaster)
      face(x, 2.59, 1.32, w * 0.39, 2.58, 0.14, dark)
      for (let i = 0; i < 11; i++) face(x, 2.69, 0.14 + 0.217 * i, w * 0.38, 0.206, 0.085, 0x564d47, wood)
      face(x, 1.27, 3.27, w * 0.49, 0.14, 2.87, dark)
      face(0, 0.08, 1.2, 1.05, 2.41, 0.1, 0x815c36, wood)
    }
    const upper = has('deck') || has('stair'),
      canopy = upper || has('stoep') || has('arches') || has('pergola')
    const span = w * 0.9,
      end = levels * 3.1
    if (canopy) {
      const landing = upper ? 3.08 : 0.045
      face(0, 1.06, landing, span + 0.17, 0.19, 2.3, has('timber') ? frame : h.plaster, wood)
      const posts = Math.max(2, Math.round(span / 4))
      for (let i = 0; i <= posts; i++) {
        const x = span * (i / posts - 0.5)
        if (doors && Math.abs(x - gx) < step * doors * 0.5 - 0.15) continue
        const r = has('arches') ? 0.43 : has('green') ? 0.23 : 0.133
        pillar(local(x, 2.06), floor + end - 0.14, r, r, yaw, frame, has('arches') ? plaster : wood)
      }
      if (has('pergola')) {
        face(0, 2.07, end - 0.14, span + 0.31, 0.18, 0.18, frame, wood)
        for (let i = 0; i <= 20; i++)
          face(span * (i / 20 - 0.5), 1.22, end - 0.02, 0.084, 0.147, 2.94, frame, wood)
      } else {
        const short = id === 'jally/11'
        const reach = short ? 2.21 : 2.55
        face(0, 1.03, end - 0.17, span + 0.52, 0.17, reach, h.roof, sheet)
        face(0, 1.03 + reach / 2, end - 0.18, span + 0.58, 0.18, 0.098, frame)
        for (let k = 0; k <= 10; k++)
          face(span * (k / 10 - 0.5), 1.21, end - 0.3, 0.084, 0.126, reach - 0.11, frame, wood)
        if (upper)
          for (let k = 0; k <= posts; k++)
            face(span * (k / posts - 0.5), 2.12, 4.41, 0.101, 2.87, 0.1, frame, wood)
      }
      if (upper || has('roofrail')) {
        for (const y of [0.23, 0.53, 0.82, 1.04]) face(0, 2.12, landing + y, span, 0.065, 0.072, frame, wood)
        for (let k = 0; k <= posts * 2; k++)
          face(span * (k / (posts * 2) - 0.5), 2.12, landing + 0.55, 0.078, 1.08, 0.084, frame, wood)
        for (const sign of [-1, 1])
          for (const rise of [0.34, 0.67, 1.01])
            face(sign * span * 0.5, 1.05, landing + rise, 0.065, 0.066, 2.12, frame, wood)
        if (has('cross'))
          for (let i = 0; i < posts; i++)
            for (const dir of [-1, 1])
              face(
                span * ((i + 0.5) / posts - 0.5),
                2.16,
                landing + 0.62,
                Math.hypot(span / posts, 0.83),
                0.063,
                0.06,
                frame,
                wood,
                dir * Math.atan2(0.83, span / posts),
              )
      }
      if (has('arches')) {
        const radius = (span / posts) * 0.5
        for (let i = 0; i < posts; i++)
          for (let k = 0; k < 16; k++) {
            const t = ((k + 0.5) * Math.PI) / 16
            face(
              -span * 0.5 + (2 * i + 1 + Math.cos(t)) * radius,
              2.06,
              1.64 + 1.11 * Math.sin(t),
              Math.hypot(radius * Math.sin(t), 1.11 * Math.cos(t)) * 0.22,
              0.21,
              0.36,
              white,
              plaster,
              Math.atan2(-1.11 * Math.cos(t), radius * Math.sin(t)),
            )
          }
      }
      if (has('stair'))
        for (let i = 0; i < 16; i++)
          pillar(local(i * 0.26 - 2, 2.73), floor + (3.12 * (i + 1)) / 16, 0.275, 1.09, yaw, 0x99735a)
    }
    if (has('chimney')) {
      const x = w * 0.34,
        y = end + h.pitch * Math.min(w, h.deep) * 0.5 + 1.09
      face(x, -1.32, (y + end - 0.37) / 2, 0.73, y - end + 0.37, 0.71, h.plaster, plaster)
      face(x, -1.32, y, 0.89, 0.129, 0.9, dark)
    }
    if (has('fan') || has('loft')) {
      const r = Math.min(1.31, w * 0.15)
      face(0, 0.055, end + 0.92, r * 2 + 0.19, 1.32, 0.093, frame)
      face(0, 0.12, end + 0.92, r * 2, 1.14, 0.055, 0x202728, pane)
      face(0, 0.16, end + 0.92, 0.072, 1.21, 0.086, frame)
      face(0, 0.16, end + 0.65, r * 2, 0.064, 0.086, frame)
    }
    if (has('shutters') || has('arches')) {
      // Short return gables over individual bays break up long eaves.
      const run = w * (has('arches') ? 0.129 : 0.142)
      for (const x of [-w * 0.32, w * 0.32]) {
        const apex = has('shutters') ? 4.4 : 3.87
        const eave = apex - run * 0.6
        for (const k of [-1, 1]) {
          face(
            x + k * run * 0.5,
            1.29,
            apex - 0.3 * run,
            run * Math.hypot(1, 0.6) + 0.1,
            0.14,
            2.94,
            h.roof,
            sheet,
            -k * 0.54,
          )
          face(
            x + k * run * 0.5,
            2.8,
            apex - 0.3 * run,
            run * Math.hypot(1, 0.6) + 0.1,
            0.18,
            0.12,
            frame,
            trim,
            -k * 0.54,
          )
        }
        for (let k = 0; k < 18; k++) {
          const t = (k + 0.5) / 18,
            high = (apex - eave) * (1 - Math.abs(2 * t - 1))
          face(
            x + run * (2 * t - 1),
            2.59,
            eave + high * 0.5,
            run / 9 + 0.002,
            high + 0.05,
            0.13,
            h.plaster,
            has('shutters') ? rock : plaster,
          )
        }
      }
    }
    if (has('porch') || has('roofrail')) {
      face(0, 0.71, 2.64, 2.53, 0.136, 1.62, h.roof, sheet)
      for (const k of [-1, 1]) pillar(local(1.09 * k, 1.28), floor + 2.6, 0.105, 0.105, yaw, frame)
    }
    if (has('tower')) {
      face(w * 0.29, -2, 5.3, 3.51, 5, 4.23, h.plaster, plaster)
      for (let j = -1; j <= 1; j++) face(w * 0.29 + j, 0.16, 6.74, 0.85, 1.56, 0.093, 0x293737, pane)
    }
    if (has('roofrail'))
      for (let i = 0; i <= 12; i++) {
        face((i / 12 - 0.5) * span, -0.05, end + 0.62, 0.053, 1.05, 0.053, dark)
        if (!i) face(0, -0.05, end + 1.12, span, 0.053, 0.053, dark)
      }
    if (drive === 'none') continue
    const mouth = path.point(s + (id === 'susan/04' ? 8 : id === 'sidney/03' ? -6 : 0), sign * 2.48)
    const door = local(gx, doors ? 0.28 : 0.08)
    if (has('lawn')) deck.add('grass', path.point(s, sign * 2.75), local(0, 0.4), span * 0.57, span * 0.54)
    const half =
      has('roofrail') || id === 'vivian/04' || id === 'susan/06'
        ? w * 0.44
        : doors === 2
          ? 3.16
          : doors
            ? 1.97
            : 1.42
    if (drive === 'strip') {
      const normal = door
        .clone()
        .sub(mouth)
        .normalize()
        .rotateAround(new T.Vector2(), Math.PI / 2)
      for (const offset of [-0.83, 0.83])
        deck.add(
          'concrete',
          mouth.clone().addScaledVector(normal, offset),
          door.clone().addScaledVector(normal, offset),
          0.35,
          0.31,
          floor,
        )
    } else
      deck.add(
        drive === 'brick'
          ? 'brick'
          : drive === 'concrete'
            ? 'concrete'
            : drive === 'grass'
              ? 'grass'
              : 'sand',
        mouth,
        door,
        half + 0.45,
        half,
        floor,
      )
    const width = Math.min(10, Math.max(6, w * 0.62))
    if (!['open', 'scrub', 'hedge'].includes(fence)) {
      const solid = ['wall', 'brick', 'stone'].includes(fence),
        slat = ['boards', 'slats', 'picket'].includes(fence)
      const H = fence === 'stone' ? 0.87 : fence === 'posts' ? 0.56 : solid || slat ? 1.32 : 0.97
      const tint = solid
        ? fence === 'stone'
          ? 0xa08b70
          : fence === 'brick'
            ? 0xb77e57
            : h.plaster
        : 0x8e7961
      for (const side of [-1, 1]) {
        const gap = half + 1.39
        const count = Math.max(1, Math.ceil((width - gap) / 1.53))
        const at = (i: number) =>
          path.point(
            s + (id === 'susan/04' ? 8 : 0) + side * (gap + ((width - gap) * i) / count),
            sign * 6.24,
          )
        for (let i = 0; i <= count; i++) {
          const p = at(i),
            a = at(i - 1)
          if (!clear(p, 3.16)) continue
          const ang = Math.atan2(a.y - p.y, p.x - a.x)
          if (!solid || i === 0)
            pillar(
              p,
              grade(p) + H + 0.07,
              solid ? 0.39 : 0.125,
              solid ? 0.39 : 0.125,
              ang,
              tint,
              solid ? rock : wood,
            )
          if (i === 0 && side === 1 && H > 0.8) part(p, grade(p) + 0.91, 0.225, 0.131, 0.41, ang, dark)
          if (!i || !clear(a, 3.16)) continue
          if (solid) {
            const mid = a.clone().lerp(p, 0.5)
            pillar(
              mid,
              grade(mid) + H,
              p.distanceTo(a) + 0.025,
              0.245,
              ang,
              tint,
              fence === 'stone' ? rock : fence === 'brick' ? brick : plaster,
            )
          } else {
            const n = slat ? 8 : fence === 'posts' ? 1 : 3
            for (let k = 0; k < n; k++) {
              const dy = (H * (k + 0.8)) / n
              beam(a, p, grade(a) + dy, grade(p) + dy, slat ? 0.111 : 0.023, slat ? tint : dark)
            }
          }
        }
      }
    }
  }
  // Public verge
  const [viv, sue, jal, sid] = paths
  // Thin overhead supply on the Vivian bend and Susan's dune frontage.
  for (const [path, spans] of [
    [viv, [31, 70, 106, 141, 174]],
    [sue, [29, 78, 121, 154, 193, 235, 258, 295, 339]],
  ] as const) {
    let last: T.Vector2 | undefined
    for (const s of spans) {
      const p = path.point(s, 4.63)
      if (!clear(p, 0.65)) continue
      const top = grade(p) + 6.33
      pillar(p, top, 0.155, 0.155, 0, 0x796449)
      part(p, top - 0.25, 0.81, 0.081, 0.08, 0, dark)
      if (last) {
        const start = last,
          wire = (t: number) => T.MathUtils.lerp(grade(start) + 6.21, top - 0.12, t) - 1.73 * t * (1 - t)
        for (let j = 0; j < 8; j++)
          beam(
            last.clone().lerp(p, j / 8),
            last.clone().lerp(p, (j + 1) / 8),
            wire(j / 8),
            wire((j + 1) / 8),
            0.021,
            dark,
            trim,
          )
      }
      last = p
    }
  }
  for (const [path, s, d] of [
    [sue, 13, -5.6],
    [sue, 15, -5.6],
    [viv, 213, 4.4],
    [jal, 127, -4.7],
  ] as const) {
    const p = path.point(s, d)
    if (clear(p, 0.64)) pillar(p, grade(p) + 0.78, 0.48, 0.33, 0, path === sue ? 0x366758 : 0xb19c71, trim)
  }
  for (const [path, s, d] of [
    [viv, 46, -4.5],
    [viv, 327, 4.83],
    [sue, 74, 4.63],
    [sue, 256, 4.6],
    [jal, 37, 4.21],
    [sid, 12, 4.54],
  ] as const) {
    for (let i = 0; i < 8; i++) {
      const p = path.point(s + i * 0.88, d + Math.sin(i) * 0.17)
      if (clear(p, 0.6))
        pillar(p, grade(p) + 0.19 + 0.11 * Math.cos(i * 2), 0.46, 0.4, i * 0.42, 0xaa9b84, rock)
    }
  }
  // The name-stone layer already covers these junctions.
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const c = canvas.getContext('2d')!
    for (const radius of [126, 117]) {
      c.beginPath()
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) * Math.PI) / 4
        c.lineTo(128 + radius * Math.cos(a), 128 + radius * Math.sin(a))
      }
      c.fillStyle = radius === 126 ? '#fffee7' : '#b02821'
      c.fill()
    }
    c.textAlign = 'center'
    c.font = 'bold 65px sans-serif'
    c.fillStyle = '#fffff2'
    c.fillText('STOP', 128, 151, 196)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    const red = standard('trim', { map, alphaTest: 0.5 })
    for (const [path, s, dir] of [
      [sid, 71, 1],
      [sid, 6, -1],
      [viv, 496, 1],
    ] as const) {
      const p = path.point(s, -dir * 3.81),
        v = path.tangent(s)
      const a = Math.atan2(-dir * v.x, -dir * v.y)
      pillar(p, grade(p) + 2.16, 0.062, 0.062, a, 0x737578, trim)
      const board = new T.Mesh(new T.PlaneGeometry(0.81, 0.81), red)
      board.position.set(p.x, grade(p) + 1.88, p.y)
      board.rotation.y = a
      board.translateZ(0.044)
      scene.add(board)
      part(p, grade(p) + 1.88, 0.49, 0.736, 0.039, a, 0x9e9e98)
    }
  }
  deck.finish()
}

export function sidePlanting(plant: (p: T.Vector2, size: number) => void) {
  const rand = random(9832)
  for (const h of Object.values(sideHomes)) {
    if (h.drive === 'none') continue
    const dense = ['scrub', 'hedge', 'boards'].includes(h.fence)
    const size = dense ? 1.4 : 0.58
    for (const side of [-1, 1]) {
      const bush = h.path.point(h.s + side * (4.7 + rand() * 2.9), Math.sign(h.d) * (5.7 + rand() * 2.7))
      for (let i = 0; i < (dense ? 32 : 9); i++) {
        const p = bush.clone().add(new T.Vector2(rand() * 4.4 - 2.2, rand() * 3.6 - 1.8))
        plant(p, size * (0.19 + rand() ** 2 * 1.19))
      }
    }
  }
  for (const [index, s, d, H] of [
    [3, 24, 6, 1.93],
    [3, 45, 6, 1.54],
    [2, 171, 6, 1.81],
    [0, 411, -8, 1.61],
    [1, 181, 7, 2.4],
    [2, 128, -9, 2.1],
    [2, 62, 8, 1.54],
  ]) {
    for (let k = 0; k < 58; k++)
      plant(paths[index].point(s + rand() * 5 - 2.5, d + rand() * 3 - 1.5), H * (0.53 + 0.66 * rand()))
  }
  // Open fynbos lots approaching Sidney and the Susan footpath.
  for (const [path, lo, hi, side] of [
    [paths[3], 5, 70, -1],
    [paths[2], 41, 79, -1],
    [paths[2], 113, 156, 1],
    [paths[1], 241, 289, 1],
    [paths[0], 335, 383, 1],
  ] as const)
    for (let i = 0; i < (hi - lo) * 13; i++)
      plant(path.point(lo + rand() * (hi - lo), side * (4 + rand() * 12)), 0.22 + rand() ** 2 * 1.26)
}
