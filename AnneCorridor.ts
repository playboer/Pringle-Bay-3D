import * as T from 'three'
import trace from './anne-trace.json'
import { latLonToWorld } from '../terrain/geoProjection'
import { height, getTerrainHeightAt } from '../terrain/land'
import { noise, random } from '../terrain/geography'
import type { Place } from './shops'
import type { Palette } from '../materials/world'

const nodes = trace.nodes.map(([x, z]) => new T.Vector2(x, z))
const along = [0]
const dirs = nodes.slice(1).map((p, i) => {
  const v = p.clone().sub(nodes[i])
  along.push(along[i] + v.length())
  return v.normalize()
})
export function anneEdge(id: string, a: T.Vector2, b: T.Vector2) {
  if (!trace.ways.includes(id)) return -1
  const k = nodes.findIndex(
    (v, i) => v.distanceToSquared(a) < 1e-5 && nodes[i + 1]?.distanceToSquared(b) < 1e-5,
  )
  return k < 0 ? -1 : along[k]
}
function centre(s: number) {
  let i = 0
  while (i + 1 < dirs.length && along[i + 1] < s) i++
  return nodes[i].clone().addScaledVector(dirs[i], s - along[i])
}
function yawAt(s: number) {
  const v = centre(s + 6).sub(centre(s - 6))
  return Math.atan2(-v.y, v.x)
}
const shift = (p: T.Vector2, yaw: number, x: number, z: number) =>
  p.clone().add(new T.Vector2(x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)))
export const onAnne = (s: number, d = 0) => shift(centre(s), yawAt(s), 0, d)

export const anneRemoved = new Set([
  ...trace.buildings.map((b) => b.id),
  ...[4, 92, 298, 249, 132, 121, 11].map((i) => 'infill/' + i),
])
type Finish = 'plaster' | 'siding' | 'facebrick' | 'stonewall'
type Roof = 'gable' | 'hip' | 'mono' | 'flat'
const white = 0xece9df,
  silver = 0xbcbfbb,
  coal = 0x474e52,
  cream = 0xddcfb6,
  green = 0x789488,
  tan = 0xbb8e67
// s is distance from Buffels, positive d is right. Local +Z faces the street.
// The mapped plans retain every vertex, including the recessed corner of 833.
function plan(
  s: number,
  d: number,
  w: number,
  depth: number,
  levels: number,
  type: Roof,
  pitch: number,
  plaster: number,
  roof: number,
  finish: Finish,
  features: string,
  drive = 0,
  turn = 0,
  mapped = 0,
) {
  const has = (flag: string) => features.split(' ').includes(flag)
  const sign = Math.sign(d)
  let yaw = yawAt(s) + (sign > 0 ? Math.PI : 0) + turn,
    p = onAnne(s, d)
  const survey = trace.buildings[mapped - 1]
  const ring = survey?.ring.slice(0, -1).map(([lon, lat]) => {
    const { x, z } = latLonToWorld(lat, lon)
    return new T.Vector2(x, z)
  })
  if (ring) {
    const edges = ring.map((v, i) => ({ a: v, b: ring[(i + 1) % ring.length] }))
    const { a, b } = edges
      .filter((e) => e.a.distanceTo(e.b) > 7)
      .sort(
        (u, v) =>
          u.a.clone().lerp(u.b, 0.5).distanceTo(centre(s)) - v.a.clone().lerp(v.b, 0.5).distanceTo(centre(s)),
      )[0]
    const angle = Math.atan2(a.y - b.y, b.x - a.x)
    yaw = angle + (Math.cos(angle - yaw) < 0 ? Math.PI : 0)
    w = a.distanceTo(b)
    p = shift(a.clone().lerp(b, 0.5), yaw, 0, -depth / 2)
  }
  const local = (x: number, z: number) => shift(p, yaw, x, z)
  const outline = ring ?? [
    local(-w / 2, -depth / 2),
    local(w / 2, -depth / 2),
    local(w / 2, depth / 2),
    local(-w / 2, depth / 2),
  ]
  return {
    s,
    d,
    w,
    depth,
    levels,
    type,
    pitch,
    plaster,
    roof,
    finish,
    drive,
    yaw,
    local,
    outline,
    sign,
    has,
    source: survey?.id,
    panels: undefined,
    sharedPlot: undefined,
    front: has('entry') && !mapped ? 2 : -1,
  }
}
export const anne: Record<string, ReturnType<typeof plan>> = {}
export function initAnne() {
  if (anne['anne/01']) return
  Object.assign(
    anne,
    Object.fromEntries(
      [
        plan(84, -25, 9, 16, 1, 'gable', 0.72, white, silver, 'siding', 'raised strip', 67),
        plan(85, 19, 15, 10, 2, 'hip', 0.24, 0xc4cdca, 0x90999a, 'siding', 'deck stair wire', 71),
        plan(132, 26, 13, 10, 2, 'hip', 0.39, 0x705541, 0x827868, 'siding', 'deck', 111),
        plan(171, 23, 14, 11, 1, 'hip', 0.47, 0xe0b77e, 0xa26a49, 'facebrick', 'pair lawn', 172.8, -0.32),
        plan(211, 24, 14, 11, 1, 'mono', 0.14, 0xae7450, coal, 'facebrick', 'stoep wire lawn', 216),
        plan(199, -21, 14, 11, 1, 'gable', 0.45, cream, 0xab8375, 'plaster', 'boards'),
        plan(233, -22, 8, 15, 1, 'gable', 0.39, white, silver, 'plaster', 'chimney lawn shutters'),
        plan(244, 23, 14, 11, 1, 'hip', 0.33, 0xcab89b, 0x87746b, 'plaster', 'garage wall', 254),
        plan(269, -17, 14, 10, 1, 'hip', 0.48, 0xd8d2c6, 0x948d82, 'plaster', 'stoep entry lawn', 277),
        plan(281, 31, 13, 11, 1, 'gable', 0.37, 0xd5c8ae, green, 'plaster', 'picket strip', 277),
        plan(287, -23, 13, 10, 1, 'gable', 0.38, white, green, 'siding', 'garage wire lawn strip', 284),
        plan(302, -20, 12, 11, 1, 'hip', 0.35, cream, green, 'plaster', 'pair slat', 304),
        plan(326, -24, 12, 11, 2, 'hip', 0.34, 0xd9cbb8, 0x858989, 'plaster', 'picket'),
        plan(345, 23, 11, 11, 2, 'flat', 0, 0x5396d2, silver, 'siding', 'garage roofrail picket', 346),
        plan(363, -17, 10, 12, 2, 'gable', 0.39, white, 0x7a8484, 'plaster', 'deck timber'),
        plan(363, 27, 11, 14, 2, 'gable', 0.49, white, coal, 'plaster', 'deck picket', 353),
        plan(383, -17, 12, 10, 2, 'flat', 0, 0xd8cebd, silver, 'stonewall', 'garage wall slat', 376),
        plan(382, 18, 11, 9, 2, 'mono', 0.13, white, coal, 'plaster', 'wire high', 382),
        plan(411, 20, 9, 11, 2, 'gable', 0.47, white, coal, 'plaster', 'deck timber', 405),
        plan(430, 24, 11, 14, 2, 'gable', 0.42, cream, coal, 'plaster', 'deck stone', 432),
        plan(451, 22, 14, 10, 2, 'mono', 0.15, 0xc5b3a0, 0x776759, 'plaster', 'deck garage stone', 449),
        plan(481, 29, 13, 11, 2, 'gable', 0.7, 0xd2cbc0, coal, 'siding', 'deck'),
        plan(503, 16, 8, 11, 1, 'gable', 0.64, white, coal, 'plaster', 'lawn'),
        plan(529, 28, 14, 12, 2, 'gable', 0.57, 0xccc3ac, coal, 'plaster', 'garage brick', 539),
        plan(566, 27, 17, 11, 2, 'mono', 0.11, 0xc3cccb, coal, 'siding', 'deck'),
        plan(580, -20, 18, 10, 2, 'flat', 0, white, silver, 'plaster', 'garage wall brick bay', 593, 0, 1),
        plan(614, -18, 12, 11, 2, 'mono', 0.083, 0x526578, coal, 'siding', 'raised', 616),
        plan(638, -19, 17, 11, 1, 'hip', 0.49, 0xc1a884, 0x817670, 'stonewall', 'pair chimney stone', 640),
        plan(646, 39, 10, 17, 1, 'gable', 0.41, 0x81a07b, green, 'siding', '', 649, 0, 2),
        plan(678, 18, 12, 14, 1, 'gable', 0.58, 0x996347, 0x40735d, 'facebrick', 'green stoep', 674, 0, 3),
        plan(690, -18, 14, 10, 2, 'flat', 0, 0x889097, 0x72777d, 'siding', 'garage wall brick', 689),
        plan(702, 24, 12, 10, 2, 'gable', 0.38, 0xbc8a5d, coal, 'facebrick', 'wire', 701),
        plan(724, -17, 15, 9, 1, 'hip', 0.29, 0xb3c3c8, silver, 'plaster', 'stoep entry', 726),
        plan(744, 18, 10, 10, 2, 'flat', 0, cream, 0x96836c, 'plaster', 'stair roofrail wire', 742, 0.87),
        plan(758, -19, 12, 11, 1, 'hip', 0.38, cream, 0xb1a794, 'plaster', 'pair brick wire', 758),
        plan(785, -19, 10, 14, 1, 'gable', 0.46, 0xc7ccca, silver, 'siding', 'garage lawn', 795),
        plan(787, 22, 15, 11, 1, 'gable', 0.34, cream, silver, 'stonewall', 'garage stone slat', 777),
        plan(827, -20, 13, 10, 1, 'gable', 0.61, white, coal, 'plaster', 'stoep garage lawn entry', 835),
        plan(825, 21, 13, 10, 1, 'gable', 0.6, white, 0xa1a39b, 'plaster', 'cape wall', 824),
        plan(848, -21, 11, 14, 1, 'gable', 0.82, 0xddd9cf, silver, 'stonewall', 'lawn brick', 849),
        plan(855, 21, 14, 10, 1, 'gable', 0.46, 0xb49b76, green, 'siding', 'boards stoep', 848),
        plan(886, -17, 19, 11, 1, 'gable', 0.33, 0xb77e56, white, 'facebrick', 'solar garage lawn', 899),
        plan(896, 21, 10, 13, 1, 'gable', 0.68, white, cream, 'plaster', 'garage', 897),
        plan(918, 18, 13, 11, 1, 'gable', 0.4, 0xb47559, silver, 'facebrick', 'pair picket lawn', 918),
        plan(939, 22, 15, 10, 1, 'gable', 0.38, white, 0xb27250, 'plaster', 'stoep brick', 943),
        plan(968, -20, 13, 11, 1, 'gable', 0.65, 0xcdd1c8, coal, 'siding', 'boards', 968),
        plan(983, 22, 12, 10, 2, 'mono', 0.19, 0x949ea3, coal, 'siding', 'raised wire carport', 986, -0.15),
        plan(997, -22, 13, 10, 2, 'gable', 0.41, white, silver, 'plaster', 'garage lawn wall', 992),
        plan(1014, 21, 15, 10, 1, 'gable', 0.44, white, coal, 'plaster', 'garage stoep picket lawn', 1002),
        plan(1035, -22, 11, 11, 1, 'gable', 0.42, cream, coal, 'plaster', 'garage slat stone', 1037),
      ]
        .sort((a, b) => a.s - b.s)
        .map((p, i) => ['anne/' + String(i + 1).padStart(2, '0'), p]),
    ),
  )
}

export function anneDetails(
  scene: T.Scene,
  standard: Palette['standard'],
  place: Place,
  floors: Map<string, number>,
  ctx: CanvasRenderingContext2D,
) {
  const box = new T.BoxGeometry(),
    support = new T.BoxGeometry()
  support.name = 'Plot support'
  const frame = standard('trim'),
    wood = standard('timber'),
    rock = standard('stonewall'),
    wall = standard('plaster'),
    sheet = standard('roof')
  const dark = 0x393b3b
  function part(
    p: T.Vector2,
    y: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    c: number,
    m = frame,
    roll = 0,
    g = box,
  ) {
    place(g, m, c, p.x, y, p.y, w, h, d, yaw, roll, 590)
  }
  function post(p: T.Vector2, top: number, w: number, d: number, yaw: number, c: number, m = wood) {
    let base = height(p.x, p.y)
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const q = shift(p, yaw, (i * w) / 2, (j * d) / 2)
        base = Math.min(base, height(q.x, q.y), getTerrainHeightAt(q.x, q.y))
      }
    base -= 0.38
    part(p, (base + top) / 2, w, top - base, d, yaw, c, m, 0, support)
  }
  function beam(a: T.Vector2, b: T.Vector2, lo: number, hi: number, w: number, c: number, m = frame) {
    const len = a.distanceTo(b)
    part(
      a.clone().lerp(b, 0.5),
      (lo + hi) * 0.5,
      Math.hypot(len, hi - lo),
      w,
      w,
      Math.atan2(a.y - b.y, b.x - a.x),
      c,
      m,
      Math.atan2(hi - lo, len),
    )
  }
  const surfaces = aprons(scene, standard, ctx)
  for (const [id, h] of Object.entries(anne)) {
    const { yaw, w, depth, local, has, sign, drive, levels, s } = h
    const floor = floors.get(id)!
    const front = (x: number, out: number) => local(x, depth / 2 + out)
    function face(
      x: number,
      out: number,
      y: number,
      width: number,
      high: number,
      deep: number,
      c: number,
      m = frame,
      angle = 0,
    ) {
      part(front(x, out), floor + y, width, high, deep, yaw, c, m, angle)
    }
    const timber = has('timber'),
      deck = has('deck'),
      garage = has('pair') || has('garage')
    const tint = timber ? 0x714931 : has('green') ? 0x387564 : white
    const wide = has('pair') ? 6.35 : 4.43
    const gx =
      s === 827
        ? 7.38
        : garage
          ? T.MathUtils.clamp((s - drive) * sign, -(w - wide) / 2 + 0.35, (w - wide) / 2 - 0.35)
          : 0
    if (garage) {
      const doorColor = has('green')
        ? green
        : s === 171
          ? 0x75553f
          : s === 580
            ? 0x404042
            : has('slat') || s === 345 || s === 918 || s === 886
              ? 0x80513b
              : 0xcac8bd
      post(
        front(gx, s === 827 ? -1.79 : 0.22),
        floor + 2.86,
        wide + 0.45,
        s === 827 ? 5.06 : 1.04,
        yaw,
        h.plaster,
        wall,
      )
      face(gx, 0.27, 2.89, wide + 0.7, 0.17, 1.44, h.roof, sheet)
      for (const k of has('pair') ? [-1, 1] : [0]) {
        const x = gx + k * 1.59,
          a = k ? 2.94 : 4.23
        face(x, 0.77, 1.24, a + 0.13, 2.52, 0.12, dark)
        face(x, 0.86, 1.19, a, 2.39, 0.12, doorColor, wood)
        for (let j = 1; j <= 10; j++) face(x, 0.934, j * 0.21, a, 0.021, 0.032, dark)
      }
    }
    function railing(y: number, out: number, span: number) {
      for (const rise of [0.12, 1.02]) face(0, out, y + rise, span, 0.078, 0.066, tint, wood)
      const n = Math.ceil(span / 0.196)
      for (let i = 0; i <= n; i++) face(span * (i / n - 0.5), out, y + 0.58, 0.034, 0.95, 0.048, tint, wood)
      for (const side of [-1, 1])
        for (const rise of [0.12, 1.02])
          face((side * span) / 2, out / 2, y + rise, 0.065, 0.073, out, tint, wood)
    }
    if (deck || has('stoep') || has('raised') || has('stair')) {
      const span = w * 0.84,
        y = deck || has('stair') ? 3.1 : 0.1
      face(0, 1.04, y, span + 0.3, 0.24, 2.36, 0x83644c, wood)
      if (y > 1) railing(y + 0.08, 2.17, span)
      const high = deck ? 5.87 : has('stair') ? 3.12 : 2.87
      if (!has('stair') || deck) face(0, 1.22, high, span + 0.68, 0.165, 2.87, h.roof, sheet)
      for (const k of [-0.5, 0, 0.5]) {
        if (garage && Math.abs(span * k - gx) < wide / 2) continue
        post(front(k * span, 2), floor + high, 0.162, 0.16, yaw, tint)
      }
    }
    if (has('stair')) {
      const x = w * 0.34,
        foot = front(x, 6.27),
        drop = Math.max(1, floor + 3.16 - height(foot.x, foot.y))
      for (let j = 0; j < 17; j++)
        face(x, 2.29 + j * 0.24, 3.06 - (j * drop) / 17, 1.17, 0.1, 0.26, 0x73513e, wood)
      for (const k of [-0.55, 0.55]) {
        for (const level of [3.04, 4.07])
          beam(front(x + k, 2.23), front(x + k, 6.27), floor + level, floor + level - drop, 0.095, tint, wood)
        for (let j = 0; j < 5; j++)
          face(x + k, 2.34 + j * 0.96, 3.46 - drop * j * 0.24, 0.06, 1.1, 0.06, tint)
      }
    }
    if (has('roofrail')) {
      railing(6.33, 0.12, w)
      for (const side of [-1, 1]) {
        for (const rise of [0.12, 1.02])
          face((side * w) / 2, -depth / 2, 6.33 + rise, 0.069, 0.073, depth, tint, wood)
        for (let j = 0; j < depth / 0.22; j++) face((side * w) / 2, -j * 0.22, 6.91, 0.047, 1, 0.038, tint)
      }
    }
    if (s === 345 || (s === 363 && sign > 0)) {
      const station = s === 345 ? 346 : 354
      const p = onAnne(station, 6.66),
        angle = yawAt(station),
        base = height(p.x, p.y)
      for (const v of [0.18, 1.1]) part(p, base + v, 6.9, 0.064, 0.068, angle, dark)
      for (let j = -20; j <= 20; j++)
        part(shift(p, angle, j * 0.169, 0), base + 0.71, 0.047, 1.19, 0.048, angle, 0x866449, wood)
      for (const k of [-1, 1]) post(shift(p, angle, k * 3.47, 0), base + 1.43, 0.143, 0.146, angle, dark)
    }
    if (has('carport'))
      for (let i = -1; i <= 1; i++) post(front(i * w * 0.4, 1.86), floor + 2.95, 0.16, 0.16, yaw, dark)
    if (has('bay')) post(front(-w * 0.24, 0.6), floor + 3.15, 2.7, 1.36, yaw, white, wall)
    if (has('chimney') || has('cape')) {
      const p = local(w * 0.34, 0)
      const top = floor + levels * 3.1 + (h.pitch * Math.min(depth, w)) / 2 + 0.96
      post(p, top, 0.84, 0.91, yaw, white, wall)
      part(p, top + 0.07, 1.05, 0.13, 1.09, yaw, dark)
    }
    if (has('solar'))
      for (let k = -3; k <= 3; k++) {
        const p = local(k * 1.12, depth * 0.21)
        part(
          p,
          floor + 3.29 + h.pitch * depth * 0.29,
          2,
          0.09,
          1.07,
          yaw + Math.PI / 2,
          0x293443,
          frame,
          Math.atan(h.pitch),
        )
      }
    if (has('lawn')) surfaces.add('grass', onAnne(s, sign * 2.48), front(0, 0.1), w * 0.68, w * 0.59)
    if (drive) {
      const end = front(gx, garage ? 0.72 : 0)
      const start = onAnne(drive, sign * 2.18)
      const half = garage ? wide / 2 + 0.21 : 1.79
      // Orient the mouth to the lane and the far edge to the threshold.
      const across = (angle: number) => new T.Vector2(Math.cos(angle), -Math.sin(angle))
      const mouth = across(yawAt(drive)).multiplyScalar(-sign)
      const threshold = across(yaw)
      if (has('strip')) {
        for (const i of [-1, 1])
          surfaces.add(
            'concrete',
            onAnne(drive + i * 0.83, sign * 2.21),
            front(-sign * i * 0.83, 0),
            0.39,
            0.34,
            floor,
          )
      } else
        surfaces.add(
          has('brick') ? 'brick' : garage ? 'concrete' : 'sand',
          start,
          end,
          half + 0.5,
          half,
          floor,
          mouth,
          threshold,
        )
      if (has('bay')) {
        for (const k of [-1, 1]) {
          const u = start
              .clone()
              .addScaledVector(mouth, k * (half + 0.73))
              .lerp(end.clone().addScaledVector(threshold, k * (half + 0.23)), 0.36),
            v = front(gx + k * (half + 0.23), 0.8)
          const n = Math.ceil(u.distanceTo(v) / 1.5)
          for (let j = 0; j < n; j++) {
            const p = u.clone().lerp(v, (j + 0.5) / n)
            post(
              p,
              height(p.x, p.y) + 1.55,
              u.distanceTo(v) / n + 0.07,
              0.31,
              Math.atan2(u.y - v.y, v.x - u.x),
              white,
              wall,
            )
          }
        }
      }

      if ((garage || has('entry')) && ![171, 580, 827, 345].includes(s)) {
        const p = onAnne(drive - half - 0.65, sign * 6.28),
          y = height(p.x, p.y)
        post(p, y + 1, 0.26, 0.25, yaw, 0xab9b82, rock)
        part(p, y + 1.04, 0.4, 0.3, 0.32, yaw, 0x727774)
        part(shift(p, yaw, 0, 0.17), y + 1.09, 0.285, 0.035, 0.034, yaw, dark)
      }
    }
    const wire = has('wire'),
      solid = has('wall') || has('stone'),
      picket = has('picket')
    if (wire || solid || picket || has('slat') || has('boards')) {
      const offset = sign * 6.65,
        span = Math.min(16, w + 2),
        n = Math.ceil(span / 1.64)
      for (let j = 0; j < n; j++) {
        const st = s + span * ((j + 0.5) / n - 0.5)
        if (
          (s === 345 && st > 342) ||
          (s === 363 && st < 358) ||
          has('bay') ||
          (drive && Math.abs(st - drive) < (garage ? wide / 2 + 1 : 2.9))
        )
          continue
        const p = onAnne(st, offset),
          y = height(p.x, p.y),
          angle = yawAt(st)
        if (solid) {
          post(
            p,
            y + (has('stone') ? 0.91 : 1.51),
            span / n + 0.035,
            0.28,
            angle,
            has('stone') ? 0xa68f77 : white,
            has('stone') ? rock : wall,
          )
        } else {
          const top = wire || picket ? 1.14 : 1.67
          post(p, y + top, 0.125, 0.125, angle, 0x665342)
          for (const dy of [0.27, top - 0.2])
            part(p, y + dy, span / n + 0.08, wire ? 0.022 : 0.073, 0.066, angle, dark)
          if (!wire)
            for (let k = 0; k < 10; k++) {
              const q = shift(p, angle, ((k - 4.5) * span) / n / 10, 0)
              post(
                q,
                height(q.x, q.y) + top,
                picket ? 0.078 : span / n / 10 - 0.007,
                0.083,
                angle,
                has('slat') ? 0x875739 : 0x9f957f,
              )
            }
        }
      }
      if (has('slat') && drive) {
        const p = onAnne(drive, offset),
          y = height(p.x, p.y)
        for (const k of [-1, 1]) {
          const q = onAnne(drive + k * 2.39, offset)
          post(q, height(q.x, q.y) + 1.91, 0.39, 0.42, yaw, 0xbdac93, rock)
        }
        for (let i = 0; i < 12; i++)
          part(p, y + 0.13 + i * 0.133, 4.51, 0.118, 0.147, yawAt(drive), 0x895132, wood)
      }
    }
  }
  // Public verge and thin overhead lines, with a break at the beach path.
  for (const row of [
    [
      [47, 4],
      [95, 4],
      [146, 4.4],
      [167.3, 5.32],
      [192, 4.2],
      [239, 4.8],
      [281, 4],
      [322, 4.4],
      [362, 4.2],
      [398, 4.2],
    ],
    [
      [612, -4.3],
      [654, -4.4],
      [696, -4.4],
      [739, -4.4],
      [779, -4.7],
      [812, -4.5],
      [865, -4.5],
      [912, -4.25],
      [941, -4.3],
      [979, -4.3],
      [1018, -4.3],
      [1054, -4.2],
    ],
  ]) {
    let prev: T.Vector2 | undefined
    for (const [s, d] of row) {
      const p = onAnne(s, d),
        y = height(p.x, p.y) + 6.67
      post(p, y, 0.177, 0.18, 0, 0x5f4939)
      part(p, y - 0.26, 1.15, 0.09, 0.083, yawAt(s) + Math.PI / 2, dark)
      if (prev) {
        const start = height(prev.x, prev.y) + 6.5
        const z = (t: number) => T.MathUtils.lerp(start, y - 0.17, t) - 2.33 * t * (1 - t)
        for (let j = 0; j < 8; j++)
          beam(
            prev.clone().lerp(p, j / 8),
            prev.clone().lerp(p, (j + 1) / 8),
            z(j / 8),
            z((j + 1) / 8),
            0.026,
            0x242627,
          )
      }
      prev = p
    }
  }
  surfaces.add('sand', onAnne(427, -2), onAnne(427, -13), 12, 10)
  surfaces.finish()
  if (typeof document !== 'undefined') {
    for (const [s, d, kind] of [
      [7, 3.36, 'stop'],
      [25, -3.39, 'hump'],
      [398, -4.02, 'parking'],
      [543, -4.56, 'parking'],
      [563, -4.1, 'parking'],
    ] as const) {
      const p = onAnne(s, d),
        y = height(p.x, p.y) + (kind === 'stop' ? 1.86 : 1.34)
      const yaw = yawAt(s) + ((kind === 'stop' ? 1 : -1) * Math.PI) / 2
      post(p, y, 0.078, 0.084, yaw, 0x958572)
      const c = document.createElement('canvas')
      c.width = c.height = 384
      const ink = c.getContext('2d')!
      ink.fillStyle = '#f0eee4'
      ink.strokeStyle = '#a33827'
      ink.lineWidth = 22
      const stop = kind === 'stop',
        hump = kind === 'hump'
      let g: T.BufferGeometry
      if (hump) {
        g = new T.PlaneGeometry(0.9, 0.9)
        ink.beginPath()
        ink.moveTo(192, 35)
        ink.lineTo(350, 295)
        ink.lineTo(34, 295)
        ink.closePath()
        ink.fill()
        ink.stroke()
        ink.fillRect(19, 318, 346, 64)
        ink.fillStyle = '#292922'
        ink.fillRect(98, 241, 188, 19)
        ink.beginPath()
        ink.arc(191, 242, 55, Math.PI, 2 * Math.PI)
        ink.fill()
        ink.font = 'bold 50px sans-serif'
        ink.fillText('20 km/h', 82, 369)
      } else {
        g = new T.CircleGeometry(stop ? 0.42 : 0.32, stop ? 8 : 40, Math.PI / 8)
        ink.fillStyle = stop ? '#a33225' : '#ece9df'
        ink.fillRect(0, 0, 384, 384)
        ink.fillStyle = stop ? 'white' : '#272d34'
        ink.lineWidth = stop ? 8 : 22
        ink.beginPath()
        if (stop) {
          ink.strokeStyle = 'white'
          for (let k = 0; k < 8; k++)
            ink.lineTo(
              192 + 177 * Math.cos(((k + 0.5) * Math.PI) / 4),
              192 + 177 * Math.sin(((k + 0.5) * Math.PI) / 4),
            )
          ink.closePath()
          ink.font = 'bold 97px sans-serif'
          ink.fillText('STOP', 53, 225, 277)
        } else {
          ink.font = 'bold 241px sans-serif'
          ink.fillText('P', 113, 277)
          ink.arc(192, 192, 177, 0, Math.PI * 2)
          ink.moveTo(68, 68)
          ink.lineTo(316, 316)
        }
        ink.stroke()
      }
      const map = new T.CanvasTexture(c)
      map.colorSpace = T.SRGBColorSpace
      for (const face of [-1, 1]) {
        const sign = new T.Mesh(
          g,
          standard('sign', face === 1 || hump ? { map, alphaTest: 0.45 } : { color: 0x939692 }),
        )
        sign.position.set(p.x, y, p.y)
        sign.rotation.y = yaw + (face < 0 ? Math.PI : 0)
        sign.translateZ(0.055)
        scene.add(sign)
      }
    }
  }
}

export function aprons(scene: T.Scene, standard: Palette['standard'], ctx: CanvasRenderingContext2D) {
  const mats = {
    brick: standard('paver', { color: 0xa5816d }),
    sand: standard('sandlot', { color: 0xcfb994, transparent: true }),
    grass: standard('verge', { color: 0xa9a775, transparent: true }),
    concrete: standard('concrete', { color: 0xd4c2aa }),
  }
  type Surface = keyof typeof mats
  const batches = new Map<Surface, { pos: number[]; uv: number[]; ids: number[] }>()
  function add(
    kind: Surface,
    a: T.Vector2,
    b: T.Vector2,
    w1: number,
    w2: number,
    floor?: number,
    mouth?: T.Vector2,
    threshold?: T.Vector2,
  ) {
    const batch = batches.get(kind) ?? { pos: [], uv: [], ids: [] }
    batches.set(kind, batch)
    const { pos, uv, ids } = batch
    const v = b.clone().sub(a),
      n = Math.ceil(v.length() * 1.7),
      m = Math.ceil(3 * Math.max(w1, w2))
    const side = new T.Vector2(-v.y, v.x).normalize()
    const at = (t: number, j: number) =>
      a
        .clone()
        .lerp(b, t)
        .addScaledVector(mouth ?? side, (2 * j - 1) * w1 * (1 - t))
        .addScaledVector(threshold ?? side, (2 * j - 1) * w2 * t)
    const first = pos.length / 3
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= m; j++) {
        const t = i / n,
          p = at(t, j / m),
          k = pos.length / 3
        const y = height(p.x, p.y) + (kind === 'grass' ? 0.035 : 0.071)
        pos.push(p.x, y + Math.max(0, (floor ?? y) - 0.01 - y) * T.MathUtils.smoothstep(t, 0.46, 1), p.y)
        uv.push(j / m, t)
        if (i < n && j < m) ids.push(k, k + 1, k + m + 1, k + 1, k + m + 2, k + m + 1)
      }
    if (floor !== undefined)
      for (const j of [0, m])
        for (let i = 0; i < n; i++) {
          const k = first + i * (m + 1) + j,
            q = pos.length / 3
          for (const id of [k, k + m + 1]) {
            const x = pos[id * 3],
              z = pos[id * 3 + 2]
            pos.push(x, height(x, z) - 0.24, z)
            uv.push(uv[id * 2], uv[id * 2 + 1])
          }
          ids.push(k, q, k + m + 1, k + m + 1, q, q + 1)
        }
    ctx.save()
    ctx.beginPath()
    for (const p of [at(0, 0), at(0, 1), at(1, 1), at(1, 0)]) ctx.lineTo(p.x, p.y)
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = '#020000'
    ctx.fill()
    ctx.restore()
  }
  function finish() {
    for (const [kind, { pos, uv, ids }] of batches) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
      g.setIndex(ids)
      g.computeVertexNormals()
      mats[kind].side = T.DoubleSide
      const mesh = new T.Mesh(g, mats[kind])
      mesh.receiveShadow = true
      mesh.renderOrder = 2
      scene.add(mesh)
    }
  }
  return { add, finish }
}

// Keep this seed separate from the town scatter. Banks are broad near the
// dunes, with breaks for sandy access, the boardwalk and mown gardens.
export function annePlanting(plant: (p: T.Vector2, h: number, lawn?: boolean) => void) {
  const rng = random(47631)
  for (const [s, d, h] of [
    [167, 5.7, 1.65],
    [166, 6, 1.53],
    [164, 7, 2.2],
    [166, 4.6, 1.2],
    [168, 7.8, 1.66],
    [240, -10, 1.16],
    [242, -11, 0.83],
    [227, -13, 1.51],
    [826, -7, 0.91],
    [828, -7, 1.06],
    [830, -7, 0.72],
  ])
    plant(onAnne(s, d), h, true)
  const gardens = Object.values(anne).filter((h) => h.has('lawn'))
  for (const sign of [-1, 1])
    for (let j = 0; j < 7600; j++) {
      const s = 34 + 1020 * rng(),
        d = 3.6 + 12 * rng(),
        p = onAnne(s, sign * d)
      if (gardens.some((h) => h.sign === sign && Math.abs(h.s - s) < h.w * 0.51)) continue
      if (sign < 0 && s > 411 && s < 441) continue
      const density = noise(0.094 * p.x, 0.094 * p.y) + 0.52 * noise(0.2 * p.x, 0.2 * p.y)
      const bank =
        (sign < 0 && (s < 165 || (s > 376 && s < 564) || (s > 864 && s < 980))) ||
        (sign > 0 && (s < 69 || (s > 392 && s < 669) || s > 1004))
      if (density < rng() * 0.89 - (bank ? 0.86 : 0.43)) continue
      const h =
        (0.56 + rng() * 0.87 + Math.max(0, density)) * Math.min(1, (d - 3) * 0.28) * (bank ? 1.26 : 0.83)
      plant(p, h)
    }
  for (const [a, b, d, h] of [
    [62, 69, -4, 0.6],
    [156, 169, 5, 1.08],
    [206, 223, -6, 1.35],
    [249, 266, 7, 1.66],
    [322, 335, 6, 1.14],
    [390, 410, 6, 2.2],
    [447, 466, 5, 1.68],
    [483, 496, 6, 1.56],
    [516, 530, 5, 1.92],
    [633, 646, 7, 1.89],
    [675, 693, 8, 1.51],
    [739, 749, -5, 0.81],
    [767, 786, -6, 1.35],
    [807, 829, 6, 1.67],
    [820, 830, -9, 1.41],
    [885, 902, -5, 1.8],
    [903, 914, 6, 0.84],
    [975, 983, 6, 0.74],
    [992, 1007, 7, 1.46],
    [1018, 1030, -6, 0.97],
    [1037, 1051, -5, 1.47],
  ]) {
    for (let s = a; s <= b; s += a === 820 ? 1.82 : 0.62)
      plant(onAnne(s, d + rng() * 0.96), h * (0.67 + rng() * 0.73), a === 820 || a === 156)
  }
  for (const k of [-1, 1])
    for (let j = 0; j < 9; j++) {
      plant(onAnne(593 + k * 4.98 - j * 0.33, -6.84 - j * 0.88), 2.65 + rng() * 1.5, true)
    }
}
