import * as T from 'three'
import trace from './buffels-trace.json'
import { height, getTerrainHeightAt } from '../terrain/land'
import { noise, random } from '../terrain/geography'
import type { Place } from './shops'
import type { Palette } from '../materials/world'

const line = trace.nodes.map(([x, z]) => new T.Vector2(x, z))
const distances = [0]
for (let i = 1; i < line.length; i++) distances.push(distances[i - 1] + line[i].distanceTo(line[i - 1]))
export function buffelsEdge(id: string, a: T.Vector2, b: T.Vector2) {
  if (!trace.ways.includes(id)) return -1
  const k = line.findIndex((v) => v.distanceToSquared(a) < 1e-5)
  return k >= 0 && line[k + 1]?.distanceToSquared(b) < 1e-5 ? distances[k] : -1
}
// Increasing station goes west from the watch booth. Positive offsets are on
// the reserve side. Interpolate the bisector at bends so the kerb stays joined.
export function onBuffels(s: number, d = 0) {
  let k = 1
  while (k < line.length - 1 && s > distances[k]) k++
  const normal = (i: number) => {
    const v = line[i]
      .clone()
      .sub(line[i - 1])
      .normalize()
    return new T.Vector2(-v.y, v.x)
  }
  const n = normal(k)
  const edge = (i: number) => {
    const m = n
      .clone()
      .add(normal(T.MathUtils.clamp(i, 1, line.length - 1)))
      .normalize()
    return m.multiplyScalar(d / m.dot(n))
  }
  const t = (s - distances[k - 1]) / (distances[k] - distances[k - 1])
  return line[k - 1]
    .clone()
    .lerp(line[k], t)
    .add(edge(k - 1).lerp(edge(k + 1), t))
}
function heading(s: number) {
  const v = onBuffels(s + 4).sub(onBuffels(s - 4))
  return Math.atan2(-v.y, v.x)
}
function shift(p: T.Vector2, yaw: number, x: number, z: number) {
  return new T.Vector2(
    p.x + x * Math.cos(yaw) + z * Math.sin(yaw),
    p.y + z * Math.cos(yaw) - x * Math.sin(yaw),
  )
}
// Explicit infill IDs prevent a proximity test from removing George Road,
// the watch booth, or properties past Anne Road.
export const buffelsInfill = new Set([296, 288, 69, 51, 216, 188, 40, 277, 88, 311].map((i) => 'infill/' + i))
type Roof = 'gable' | 'hip' | 'mono' | 'flat'
type Finish = 'plaster' | 'facebrick' | 'stonewall' | 'siding'
const zinc = 0xbec2bf,
  chalk = 0xe6e3d8,
  slate = 0x484e53
function building(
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
  flags: string,
  drive = 0,
  turn = 0,
) {
  const yaw = heading(s) + turn,
    center = onBuffels(s, d)
  const local = (x: number, z: number) => shift(center, yaw, x, z)
  const outline = [
    local(-w / 2, -depth / 2),
    local(w / 2, -depth / 2),
    local(w / 2, depth / 2),
    local(-w / 2, depth / 2),
  ]
  const has = (name: string) => flags.split(' ').includes(name)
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
    has,
    local,
    yaw,
    outline,
    panels: undefined,
    sharedPlot: undefined,
    front: has('entry') ? 2 : -1,
  }
}
export const buffels: Record<string, ReturnType<typeof building>> = Object.fromEntries(
  [
    building(107, -35, 10.3, 13, 1, 'gable', 0.32, 0xe0d8b9, zinc, 'plaster', 'station', 105),
    building(226, -22, 10, 14, 1, 'gable', 0.77, 0xb49876, 0x70907d, 'facebrick', 'gate entry', 232),
    building(249, -23, 20, 10, 1, 'hip', 0.18, 0x819388, 0x84a39c, 'plaster', 'entry double garden', 259),
    building(277, -25, 11, 11, 2, 'mono', 0.23, 0xcec6b7, slate, 'plaster', 'stone terrace garage', 286),
    building(
      306,
      -27,
      13,
      11,
      2,
      'gable',
      0.29,
      0xdedddd,
      0x717b7e,
      'siding',
      'deck peak stair integrated',
      306,
    ),
    building(328, -24, 15, 10, 1, 'gable', 0.27, 0x92b7bf, zinc, 'siding', 'stoep blue', 323),
    building(346, -24, 12, 10, 1, 'gable', 0.5, 0xd2b692, chalk, 'plaster', 'chimney stoep', 337),
    building(365, -21, 13, 10, 2, 'mono', 0.23, chalk, 0x666665, 'plaster', 'deck slats', 356, 0.12),
    building(389, -32, 11, 13, 2, 'gable', 0.45, 0xcfba94, slate, 'plaster', 'deck slats'),
    building(408, -23, 12, 10, 1, 'gable', 0.4, 0xdadad3, zinc, 'plaster', 'entry gate', 405),
    building(407, 25, 21, 11, 1, 'gable', 0.28, 0x9e987e, 0xae7853, 'plaster', 'tanks'),
    building(427, -22, 12, 11, 1, 'mono', 0.18, 0x998777, slate, 'siding', 'stoep', 425),
    building(450, -30, 10, 13, 1, 'gable', 0.87, 0xba9273, 0xaa5840, 'facebrick', 'integrated pair', 449),
    building(474, -31, 13, 11, 2, 'gable', 0.38, 0xc6aa7a, 0x706966, 'stonewall', 'deck', 471),
    building(505, -27, 11, 10, 2, 'mono', 0.087, 0xb3c1ca, slate, 'plaster', 'deck recess', 509),
    building(522, -27, 9, 13, 1, 'gable', 0.93, 0x495057, 0x394049, 'siding', 'integrated pair chimney', 522),
    building(533, -22, 9, 8, 1, 'mono', 0.08, 0x606870, slate, 'siding', 'raised'),
    building(545, -19, 10, 7, 1, 'mono', 0.09, 0x505961, slate, 'siding', 'raised stoep', 546),
    building(639, -28, 17, 11, 1, 'gable', 0.53, 0xcdc5b3, zinc, 'plaster', 'stoep dormer slats'),
    building(
      682,
      -29,
      19,
      11,
      1,
      'gable',
      0.34,
      0xd7bda3,
      0xd6d7cf,
      'plaster',
      'precast garage pair entry',
      670,
    ),
    building(
      724,
      -27,
      17,
      11,
      1,
      'gable',
      0.38,
      0xd6d8d1,
      slate,
      'plaster',
      'chimney timber stoep garage peak solar',
      709,
    ),
    building(757, -30, 15, 10, 1, 'hip', 0.29, 0xd5d0c4, zinc, 'plaster', 'pickets stoep', 750),
  ].map((plan, i) => ['buffels/' + String(i + 1).padStart(2, '0'), plan]),
)

type Standard = Palette['standard']
export function buffelsDetails(
  scene: T.Scene,
  standard: Standard,
  place: Place,
  floors: Map<string, number>,
  ctx: CanvasRenderingContext2D,
) {
  const block = new T.BoxGeometry(),
    postBox = new T.BoxGeometry(),
    drum = new T.CylinderGeometry(0.5, 0.5, 1, 24)
  postBox.name = 'Plot support'
  const wood = standard('timber'),
    stone = standard('stonewall'),
    plaster = standard('plaster'),
    trim = standard('trim'),
    roof = standard('roof'),
    glass = standard('window')
  const dark = 0x34393a
  function part(
    p: T.Vector2,
    y: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    c: number,
    m = trim,
    roll = 0,
    g: T.BufferGeometry = block,
  ) {
    place(g, m, c, p.x, y, p.y, w, h, d, yaw, roll, 680)
  }
  function pier(p: T.Vector2, top: number, w: number, d: number, yaw: number, c: number, m = wood) {
    const bottom =
      Math.min(
        ...[-1, 1].flatMap((a) =>
          [-1, 1].map((b) => {
            const q = shift(p, yaw, (a * w) / 2, (b * d) / 2)
            return Math.min(height(q.x, q.y), getTerrainHeightAt(q.x, q.y))
          }),
        ),
        height(p.x, p.y),
      ) - 0.38
    part(p, (bottom + top) * 0.5, w, top - bottom, d, yaw, c, m, 0, postBox)
  }
  function link(a: T.Vector2, b: T.Vector2, lo: number, hi: number, w: number, c: number, m = trim) {
    const span = a.distanceTo(b)
    part(
      a.clone().lerp(b, 0.5),
      (lo + hi) / 2,
      Math.hypot(span, hi - lo),
      w,
      w,
      Math.atan2(a.y - b.y, b.x - a.x),
      c,
      m,
      Math.atan2(hi - lo, span),
    )
  }
  function label(p: T.Vector2, y: number, yaw: number, w: number, h: number, text: string, warning = false) {
    if (typeof document === 'undefined') return
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = Math.round((1024 * h) / w)
    const pen = canvas.getContext('2d')!
    if (warning) {
      pen.beginPath()
      pen.moveTo(512, 45)
      pen.lineTo(965, 970)
      pen.lineTo(59, 970)
      pen.closePath()
      pen.fillStyle = 'white'
      pen.fill()
      pen.lineJoin = 'round'
      pen.strokeStyle = '#b32f23'
      pen.lineWidth = 86
      pen.stroke()
      pen.fillStyle = '#212421'
      pen.beginPath()
      pen.ellipse(512, 793, 220, 146, 0, Math.PI, Math.PI * 2)
      pen.fill()
    } else {
      pen.font = 'bold ' + Math.floor(canvas.height * 0.84) + 'px sans-serif'
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      pen.fillStyle = '#202522'
      pen.fillText(text, 512, canvas.height * 0.54, 1008)
    }
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    const sign = new T.Mesh(
      new T.PlaneGeometry(w, h),
      standard('sign', { map, alphaTest: 0.36, side: T.DoubleSide }),
    )
    sign.position.set(p.x, y, p.y)
    sign.rotation.y = yaw
    scene.add(sign)
  }
  const pads = surfacing(scene, standard, ctx)
  for (const [id, h] of Object.entries(buffels)) {
    const { w, depth, levels, local, yaw, has, s, drive } = h
    const floor = floors.get(id)!
    const front = (x: number, out: number) => local(x, depth / 2 + out)
    function face(
      x: number,
      out: number,
      y: number,
      width: number,
      tall: number,
      deep: number,
      c: number,
      m = trim,
      roll = 0,
    ) {
      part(front(x, out), floor + y, width, tall, deep, yaw, c, m, roll)
    }
    function shutter(x: number, out: number, width: number, tall: number, c: number) {
      face(x, out, tall / 2, width + 0.24, tall + 0.29, 0.19, chalk)
      face(x, out + 0.12, tall / 2, width, tall, 0.16, dark)
      face(x, out + 0.21, tall / 2, width - 0.14, tall - 0.1, 0.05, c)
      for (let y = 0.17; y < tall; y += 0.17) face(x, out + 0.24, y, width - 0.12, 0.014, 0.016, 0x555954)
    }
    const station = has('station')
    const garage = has('garage') || has('blue') || has('double')
    const left = has('precast') || has('timber') || has('blue')
    const pair = has('pair') || has('double')
    const gx = (left ? -1 : 1) * (w / 2 + (has('double') || has('blue') ? -2.7 : 2.35))
    if (station) {
      for (const k of [-1, 1]) shutter(2.65 * k, 0.12, 4.36, 4.89, 0x999d9a)
      label(front(0, 0.095), floor + 5.57, yaw, 10.7, 0.58, 'FIRE STATION  ·  BRANDWEERSTASIE')
      face(0, 0.14, 6.27, 0.69, 0.82, 0.14, 0x374147)
      for (const k of [-1, 1]) face(k * 4.84, 0.3, 0.6, 0.23, 1.45, 0.24, 0xd8a94a)
    }
    if (garage) {
      const width = pair ? 7.25 : 5.4,
        out = has('double') ? 2.13 : 1.13
      const tint = has('blue') ? 0xa9d0d1 : h.plaster
      pier(front(gx, out - 3.6), floor + 3.06, width, 7.2, yaw, tint, has('blue') ? wood : plaster)
      face(gx, out - 3.6, 3.11, width + 0.3, 0.18, 7.49, h.roof, roof)
      if (pair)
        for (const sign of [-1, 1])
          shutter(gx + sign * 1.64, out + 0.06, 2.95, 2.38, has('precast') ? 0x735041 : chalk)
      else shutter(gx, out + 0.06, 4.6, 2.39, has('blue') ? chalk : has('terrace') ? 0x745645 : slate)
    }
    if (has('integrated')) {
      if (pair)
        for (const sign of [-1, 1]) shutter(sign * 1.74, 0.19, 3.24, 2.42, has('chimney') ? slate : chalk)
      else shutter(-3.88, 0.21, 2.82, 2.42, zinc)
    }
    if (has('chimney')) {
      const p = local(-w * 0.23, 0),
        top = floor + 3.12 + h.pitch * Math.min(depth, w) * 0.5 + 1.23
      pier(p, top, 0.94, 0.99, yaw, has('integrated') ? dark : chalk, plaster)
      part(p, top + 0.07, 1.08, 0.15, 1.12, yaw, dark)
    }
    if (has('deck') || has('stoep') || has('terrace')) {
      const raised = levels === 2,
        span = has('recess') ? w * 0.67 : has('peak') ? w * 0.85 : w * 0.92
      const x0 = has('recess') ? -1.35 : 0,
        top = raised ? 6 : 2.86
      face(x0, 1.12, 0.075, span, 0.21, 2.42, 0x867d6d, wood)
      face(x0, 1.15, top, span + 0.43, 0.17, 2.81, h.roof, roof)
      if (raised) {
        face(x0, 1.16, 3.08, span, 0.23, 2.6, has('slats') ? 0x734932 : chalk, has('slats') ? wood : plaster)
        for (const y of [3.26, 4.18]) face(x0, 2.42, y, span, 0.065, 0.071, dark)
        if (has('recess') || has('terrace')) face(x0, 2.41, 3.72, span, 0.87, 0.034, 0x637574, glass)
        else
          for (let k = 0; k <= span * 5; k++)
            face(x0 - span / 2 + k * 0.2, 2.43, 3.72, 0.027, 0.94, 0.03, has('stair') ? chalk : dark)
        for (const side of [-1, 1])
          for (const y of [3.26, 4.18]) face(x0 + (side * span) / 2, 1.2, y, 0.062, 0.065, 2.43, dark)
      }
      for (const t of [-0.5, 0, 0.5])
        pier(front(x0 + span * t, 2.21), floor + top, 0.21, 0.21, yaw, has('slats') ? 0x614032 : chalk)
      if (has('peak')) {
        // White bargeboards and a recessed triangular gable face.
        const triangle = new T.BufferGeometry()
        const vertices = [front(-3.06, 2.58), front(3.06, 2.58), front(0, 2.58)]
        triangle.setAttribute(
          'position',
          new T.Float32BufferAttribute(
            vertices.flatMap((p, j) => [p.x, floor + top + (j === 2 ? 1.47 : 0.04), p.y]),
            3,
          ),
        )
        triangle.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 6, 0, 3, 1.48], 2))
        triangle.computeVertexNormals()
        const gable = new T.Mesh(triangle, standard('plaster', { color: h.plaster, side: T.DoubleSide }))
        gable.castShadow = gable.receiveShadow = true
        scene.add(gable)
        for (const k of [-1, 1]) face(k * 1.51, 2.77, top + 0.77, 3.58, 0.22, 0.15, chalk, trim, -k * 0.467)
        for (const k of [-1, 1]) face(k * 1.47, 0.8, top + 0.77, 3.65, 0.18, 3.85, slate, roof, -k * 0.47)
        face(0, 2.25, top + 0.8, 0.19, 1.55, 0.18, chalk)
      }
      if (has('stair')) {
        for (const x of [-2.73, 2.73]) pier(front(x, 2.24), floor + top, 0.27, 0.26, yaw, chalk, plaster)
        face(0, 2.23, 5.88, span, 0.23, 0.34, chalk)
        face(0, 2.29, 3.06, span, 0.35, 0.436, chalk, plaster)
        for (const x of [-2.04, 2.04]) face(x, 0.22, 1.17, 0.094, 2.34, 0.09, chalk)
        for (const x of [-1.6, 1.6]) {
          face(x, 0.035, 1.24, 2.6, 2.43, 0.13, 0x24292c)
          face(x, 0.13, 1.24, 2.45, 2.29, 0.055, 0x273436, glass)
        }
        for (let k = 0; k < 17; k++)
          face(w / 2 + 0.6, 2.5 - k * 0.285, 3.08 - k * 0.19, 1.15, 0.11, 0.31, 0x95745b, wood)
        for (const x of [w / 2 + 0.05, w / 2 + 1.14]) {
          for (const y of [3.04, 4.08])
            link(front(x, 2.65), front(x, -2.32), floor + y, floor + y - 3.25, 0.101, chalk)
          for (let i = 0; i <= 5; i++) face(x, 2.55 - i * 0.95, 3.54 - i * 0.63, 0.065, 1.07, 0.065, chalk)
        }
      }
    }
    if (has('recess')) {
      shutter(4.05, 3.09, 3.13, 2.48, 0x453f39)
      face(4.05, 3.17, 2.65, 3.51, 0.21, 0.31, chalk)
      face(0.07, 0.125, 1.2, 3.26, 2.43, 0.083, dark)
      face(0.07, 0.2, 1.2, 3.14, 2.29, 0.05, 0x35424a, glass)
      face(0, 1.96, 3.05, w, 0.31, 1.53, chalk, plaster)
      pier(front(4.05, 1.46), floor + 6.1, 3.68, 2.93, yaw, h.plaster, plaster)
      face(4.05, 3, 4.99, 2.12, 1.18, 0.16, chalk)
      face(4.05, 3.1, 4.99, 1.98, 1.05, 0.08, dark)
      face(4.05, 3.16, 4.99, 1.9, 1.0, 0.04, 0x536778, glass)
      face(4.05, 1.5, 6.22, 4.03, 0.16, 3.52, slate, roof)
    }
    if (has('dormer'))
      for (const x of [-4.3, 0, 4.3]) {
        const p = local(x, 2.2)
        place(
          block,
          trim,
          0x435058,
          p.x,
          floor + 5.03,
          p.y,
          1.48,
          0.08,
          0.96,
          yaw + Math.PI * 0.5,
          Math.atan(h.pitch),
          600,
        )
      }
    if (has('raised')) face(0, 1, 0.14, w * 0.9, 0.29, 2.1, 0x81634d, wood)
    if (has('solar') || has('tanks')) {
      const pitch = Math.atan(h.pitch)
      for (let j = 0; j < 12; j++) {
        const p = local((j - 5.5) * 1.21, depth * 0.23 * (has('tanks') ? -1 : 1))
        place(
          block,
          trim,
          has('solar') ? 0x293542 : 0x6a5047,
          p.x,
          floor + 3.29 + h.pitch * depth * 0.27 + (has('tanks') ? 1.27 : 0),
          p.y,
          has('tanks') ? 3.1 : 2.3,
          0.094,
          1.18,
          yaw + Math.PI * 0.5,
          has('tanks') ? -0.92 : pitch,
          560,
        )
      }
    }
    if (has('tanks')) {
      for (const x of [-7, -3, 0, 3, 7]) {
        const post = local(x, -depth * 0.23)
        part(post, floor + 4.85, 0.074, 2.48, 0.076, yaw, dark)
      }
      for (const y of [-0.9, 0, 0.9]) {
        const p = local(0, -depth * 0.23 + y * 0.65)
        part(p, floor + 4.56 + h.pitch * depth * 0.27 + y * 0.86, 14.6, 0.052, 0.09, yaw, dark)
      }
      for (let k = -2; k <= 2; k++) {
        const p = local(2.27 * k, -depth / 2 - 1.47),
          y = height(p.x, p.y)
        part(p, y + 1.12, 2.11, 2.68, 2.11, yaw, 0x705236, trim, 0, drum)
        for (const dy of [0.5, 1.22, 1.94]) part(p, y + dy, 2.14, 0.065, 2.14, yaw, 0x4c3928, trim, 0, drum)
        part(p, y + 2.49, 0.54, 0.13, 0.54, yaw, dark, trim, 0, drum)
      }
    }

    const setback = -h.d - depth / 2
    const gxWorld = garage ? s + gx : drive
    if (drive) {
      const width = station
        ? 14
        : has('stair')
          ? 15
          : has('integrated')
            ? 7.38
            : has('recess')
              ? 6.25
              : has('double')
                ? 7.2
                : has('stone')
                  ? 5.3
                  : has('blue')
                    ? 6
                    : 3.6
      const gravel = has('gate') || has('pickets') || has('raised') || has('recess') || has('precast')
      const clay = has('stair') || has('integrated') || has('slats')
      const end = garage ? gxWorld : station ? s : has('recess') ? s + 3 : has('integrated') ? s : drive
      const reach = station
        ? setback + 0.45
        : has('recess')
          ? setback - 2.76
          : garage
            ? setback - (has('double') ? 1.95 : 0.94)
            : setback + 0.3
      if (has('precast')) {
        for (const sign of [-1, 1])
          pads.strip('track', drive + sign * 0.78, end + sign * 0.78, 2.18, reach, 0.62, 0.58)
      } else
        pads.strip(
          station ? 'yard' : clay ? 'brick' : gravel ? 'track' : 'cement',
          drive,
          end,
          has('stair') ? 6.65 : 2.14,
          reach,
          width + (station ? 4 : 1.55),
          width,
          floor - 0.03,
        )
      if (
        s < 600 &&
        !station &&
        !has('recess') &&
        !has('slats') &&
        !has('integrated') &&
        !has('gate') &&
        !has('raised')
      ) {
        const a = Math.min(drive, s - w / 2) - 1,
          b = Math.max(drive, s + w / 2) + 1
        pads.strip('lawn', (a + b) / 2, (a + b) / 2, 3.05, setback + 0.2, b - a, b - a)
      }
      if ([249, 277, 306, 328, 502, 544, 676, 716].includes(s)) {
        const p = onBuffels(drive - width / 2 - 1.05, -6.35),
          y = height(p.x, p.y)
        pier(p, y + 0.89, 0.34, 0.28, yaw, 0xcbbe9c, stone)
        part(p, y + 0.89, 0.43, 0.26, 0.35, yaw, 0xccbea3)
        part(shift(p, yaw, 0, 0.185), y + 0.93, 0.305, 0.032, 0.02, yaw, dark)
      }
    }
    // Deliberately open lawns in the first residential run. All other
    // boundaries follow the local grade between posts.
    const fence =
      has('stone') || has('slats') || has('precast') || has('pickets') || has('timber') || has('gate')
    if (fence) {
      const wide = has('precast') ? 21 : has('timber') ? 18 : has('pickets') ? 15 : has('stone') ? 7 : 10
      const offset = has('stone') ? 9.1 : has('gate') ? 8.8 : has('timber') ? 10.5 : has('precast') ? 12 : 9
      const count = Math.ceil((2 * wide) / 1.85)
      for (let j = 0; j < count; j++) {
        const a = s - wide + (2 * wide * j) / count,
          b = a + (2 * wide) / count,
          k = (a + b) / 2
        if (drive && Math.abs(k - drive) < (has('timber') ? 3.6 : 2.4)) continue
        const p = onBuffels(k, -offset),
          y = height(p.x, p.y),
          theta = heading(k)
        if (has('stone') || has('precast')) {
          const top = has('stone') ? 0.82 : 1.44
          pier(
            p,
            y + top,
            b - a + 0.02,
            0.27,
            theta,
            has('stone') ? 0xbfb29a : 0xc5c1af,
            has('stone') ? stone : plaster,
          )
          const pierPoint = onBuffels(a, -offset)
          pier(
            pierPoint,
            height(pierPoint.x, pierPoint.y) + 1.7,
            0.24,
            0.31,
            theta,
            has('stone') ? 0x987257 : 0xbab6a6,
            stone,
          )
          if (has('stone'))
            for (let i = 0; i < 7; i++)
              part(p, y + top + 0.09 + 0.124 * i, b - a, 0.096, 0.13, theta, 0x72533d, wood)
          else {
            part(p, y + 1.62, b - a, 0.067, 0.235, theta, 0xc5c1af)
            for (let i = 0; i < 9; i++)
              part(
                shift(p, theta, ((i + 0.5) / 9 - 0.5) * (b - a), 0),
                y + 1.51,
                0.066,
                0.19,
                0.12,
                theta,
                0xb2ac95,
              )
          }
        } else {
          const plain = has('gate'),
            picket = has('pickets'),
            high = picket ? 1.05 : plain ? 0.95 : 1.71
          pier(p, y + high, 0.11, 0.11, theta, 0x786a54)
          for (const dy of [0.21, high - 0.18])
            part(p, y + dy, b - a + 0.02, 0.07, 0.06, theta, 0x605746, wood)
          if (!plain) {
            const n = picket ? 9 : 12
            for (let i = 0; i < n; i++) {
              const q = shift(p, theta, ((i + 0.5) / n - 0.5) * (b - a), 0.045)
              pier(
                q,
                height(q.x, q.y) + high + 0.04 * noise(k, i),
                picket ? 0.097 : (b - a) / n - 0.009,
                0.062,
                theta,
                has('slats') ? 0x695242 : i % 3 === 0 ? 0x918b79 : 0x9e9887,
              )
            }
          }
        }
      }
    }
  }
  // The stop faces traffic leaving Buffels, with its bare reverse seen on entry.
  if (typeof document !== 'undefined') {
    const p = onBuffels(7.35, 3.17),
      y = height(p.x, p.y) + 1.83,
      theta = heading(7.35) + Math.PI / 2
    pier(p, y, 0.078, 0.076, theta, 0x919c98, trim)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const pen = canvas.getContext('2d')!
    pen.fillStyle = '#a3291b'
    pen.fillRect(0, 0, 512, 512)
    pen.strokeStyle = 'white'
    pen.lineWidth = 10
    pen.beginPath()
    for (let i = 0; i < 8; i++)
      pen.lineTo(
        256 + 235 * Math.cos(((i + 0.5) * Math.PI) / 4),
        256 + 235 * Math.sin(((i + 0.5) * Math.PI) / 4),
      )
    pen.closePath()
    pen.stroke()
    pen.fillStyle = 'white'
    pen.font = 'bold 134px sans-serif'
    pen.fillText('STOP', 62, 301, 388)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    for (const side of [1, -1]) {
      const disk = new T.Mesh(
        new T.CircleGeometry(0.45, 8, Math.PI / 8),
        standard('sign', side === 1 ? { map } : { color: 0x929795 }),
      )
      disk.rotation.y = theta + (side === 1 ? 0 : Math.PI)
      disk.position.set(p.x, y, p.y)
      disk.translateZ(0.052)
      scene.add(disk)
    }
  }
  // Traffic calming on the Buffels carriageway, with repeater faces
  // turned towards approaching drivers. Junction name stones are provided
  // by the town-wide OSM marker layer.
  for (const [s, d] of [
    [381, -3.7],
    [440, 3.9],
    [629, 3.8],
  ]) {
    const p = onBuffels(s, d),
      y = height(p.x, p.y)
    pier(p, y + 2.12, 0.061, 0.061, 0, 0x9d9e92, trim)
    label(p, y + 1.93, heading(s) + ((d < 0 ? -1 : 1) * Math.PI) / 2, 0.88, 0.88, '', true)
  }
  for (const [s, d] of [
    [112, -4.7],
    [115, 5.6],
    [175, -4.4],
    [594, -3.7],
    [688, 4.1],
    [857, -4.65],
  ]) {
    const p = onBuffels(s, d),
      y = height(p.x, p.y)
    pier(p, y + 0.7, 0.17, 0.16, heading(s), s === 112 ? 0xd8a141 : 0xdbd4b8, stone)
    part(p, y + 0.54, 0.185, 0.135, 0.184, heading(s), 0x923c2c)
  }
  for (const s of [52, 560, 650]) {
    const p = onBuffels(s, -6.5),
      y = height(p.x, p.y)
    pier(p, y + 5.9, 0.163, 0.17, heading(s), 0x665445)
    part(p, y + 5.52, 0.86, 0.089, 0.097, heading(s), 0x635039, wood)
  }
  pads.finish()
}

// Fine draped triangle strips. Keep all apron tops below the mapped road.
function surfacing(scene: T.Scene, standard: Standard, ctx: CanvasRenderingContext2D) {
  const materials = {
    yard: standard('concrete', { color: 0xc8956f, roughness: 0.95 }),
    brick: standard('paver', { color: 0xd9987a, roughness: 0.91 }),
    cement: standard('concrete', { color: 0xbcb5a6, roughness: 0.93 }),
    bank: standard('verge', { color: 0xb8ab6d, roughness: 0.91, transparent: true }),
    lawn: standard('verge', { color: 0xb5aa72, transparent: true }),
    track: standard('sandlot', { color: 0xd6bd96, transparent: true }),
    soil: standard('sandlot', { color: 0xd4c6a6, transparent: true }),
    drainSand: standard('sandlot', { color: 0xccaf85, transparent: true }),
    drain: standard('concrete', { color: 0xd3cfb8 }),
  }
  type Surface = keyof typeof materials
  const batches = new Map<Surface, { pos: number[]; uv: number[]; indices: number[] }>()
  function strip(
    kind: Surface,
    a: number,
    b: number,
    near: number,
    far: number,
    w0: number,
    w1: number,
    threshold?: number,
  ) {
    const cross = kind === 'drain' || kind === 'drainSand'
    const data = batches.get(kind) ?? { pos: [], uv: [], indices: [] }
    batches.set(kind, data)
    const { pos, uv, indices } = data
    const first = pos.length / 3
    const n = Math.ceil(Math.hypot(b - a, near - far) * 1.75),
      m = Math.ceil(Math.max(w0, w1) * 1.6)
    ctx.save()
    ctx.beginPath()
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        s = T.MathUtils.lerp(a, b, t),
        d = T.MathUtils.lerp(near, far, t)
      const width = T.MathUtils.lerp(w0, w1, t)
      for (let j = 0; j <= m; j++) {
        const k = (j / m - 0.5) * width
        const p = cross ? onBuffels(s, d + k) : onBuffels(s + k, -d)
        const idx = pos.length / 3
        const lift =
          kind === 'drainSand'
            ? 0.041
            : cross
              ? 0.081
              : kind === 'lawn' || kind === 'soil' || kind === 'bank'
                ? 0.032
                : 0.074
        const y = height(p.x, p.y) + lift
        const rise =
          threshold === undefined ? 0 : Math.max(0, threshold - y) * T.MathUtils.smoothstep(t, 0.51, 1)
        pos.push(p.x, y + rise, p.y)
        uv.push(j / m, t)
        if (i < n && j < m) indices.push(idx, idx + 1, idx + m + 1, idx + 1, idx + m + 2, idx + m + 1)
      }
    }
    if (threshold !== undefined) {
      // Retain the ramp edges into the grade. Width varies with the apron.
      function skirt(i: number, j: number) {
        const a = pos.length / 3
        for (const id of [i, j]) {
          const x = pos[id * 3],
            z = pos[id * 3 + 2]
          pos.push(x, height(x, z) - 0.26, z)
          uv.push(uv[2 * id], uv[2 * id + 1])
        }
        indices.push(i, a, j, j, a, a + 1)
      }
      for (let i = 0; i < n; i++)
        for (const side of [0, m]) {
          const k = first + i * (m + 1) + side
          skirt(k, k + m + 1)
        }
      for (let j = 0; j < m; j++) skirt(first + n * (m + 1) + j, first + n * (m + 1) + j + 1)
    }
    if (!cross && kind !== 'bank') {
      for (const [s, d] of [
        [a - w0 / 2, -near],
        [a + w0 / 2, -near],
        [b + w1 / 2, -far],
        [b - w1 / 2, -far],
      ]) {
        const p = onBuffels(s, d)
        ctx.lineTo(p.x, p.y)
      }
      ctx.fillStyle = '#020000'
      ctx.globalCompositeOperation = 'lighter'
      ctx.fill()
    }
    ctx.restore()
  }
  strip('bank', 692, 692, 2.04, 10.7, 100, 100)
  strip('bank', 307, 307, 1.56, 8.4, 28, 28)
  strip('bank', 413, 413, -2.84, -18, 37, 37)
  strip('soil', 505, 505, 2.32, 17, 14, 12)
  strip('drain', 177, 687, 2.61, 2.61, 0.44, 0.41)
  for (const [a, b] of [
    [43, 87],
    [117, 170],
    [191, 230],
    [350, 396],
    [453, 492],
    [528, 607],
    [626, 856],
  ])
    strip('drainSand', a, b, -3, -3, 1.34, 1.38)
  function finish() {
    for (const [kind, { pos, uv, indices }] of batches) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
      g.setIndex(indices)
      g.computeVertexNormals()
      const mat = materials[kind]
      mat.side = T.DoubleSide
      const mesh = new T.Mesh(g, mat)
      mesh.receiveShadow = true
      mesh.name = 'Buffels ' + kind
      mesh.renderOrder = 2
      scene.add(mesh)
    }
  }
  return { strip, finish }
}

// The wetland is open except for the belt of taller growth at the tanks.
// Use a separate stream, after the town-wide scatter has finished.
export function buffelsPlanting(
  place: (...args: [...Parameters<Place>, inClearing?: boolean]) => void,
  card: T.BufferGeometry,
  leaf: T.MeshStandardMaterial,
  crown: T.MeshStandardMaterial,
  wood: T.MeshStandardMaterial,
  excluded: (x: number, z: number) => boolean,
) {
  const rng = random(43701),
    branch = new T.CylinderGeometry(0.29, 0.5, 1, 7)
  for (let i = 0; i < 24600; i++) {
    const s = 42 + 818 * rng(),
      right = rng() < 0.58
    const d = 3.9 + (right ? 25 : 12) * rng() ** 1.45
    const p = onBuffels(s, right ? d : -d)
    const density = noise(0.077 * s, 0.28 * d) + 0.41 * noise(0.57 * s, 0.37 * d)
    if (density < -0.51 || excluded(p.x, p.y)) continue
    if (right && s > 395 && s < 421) continue
    if (!right && ((s > 295 && s < 318) || (s > 494 && s < 527) || (s > 655 && s < 737 && d < 5))) continue
    if (!right && ((s > 80 && s < 121) || (s > 641 && s < 733 && d > 10))) continue
    const reed = s > 754 && s < 803
    const h = (reed ? 1.65 : s > 633 && !right ? 0.42 : 1.17) * (0.47 + 0.88 * rng() + 0.39 * density)
    place(card, leaf, 0x797452, p.x, height(p.x, p.y), p.y, h * (reed ? 0.72 : 1.79), h, 1, 0, 0, 590)
  }
  // Low tussocks on the worn edges, separated from the tall thickets.
  for (const [start, end, left, right, n] of [
    [647, 664, -8.8, -3.2, 540],
    [675, 702, -10, -3.3, 1190],
    [714, 737, -9, -3.14, 1080],
    [397, 421, 3.5, 14, 505],
    [235, 253, -9, -4, 192],
    [291, 319, -5.5, -3.3, 208],
    [493, 502, -13, -4.7, 350],
    [514, 517, -14, -4, 253],
    [529, 533, -14, -4, 109],
    [328, 337, -8, -4, 108],
  ]) {
    for (let j = 0; j < n; j++) {
      const s = start + rng() * (end - start),
        d = left + rng() * (right - left)
      const p = onBuffels(s, d)
      const tall = j % 11 === 0 && Math.abs(d) > 6
      const h = (tall ? 0.93 : 0.21) + rng() * (tall ? 0.78 : 0.44)
      if (noise(s * 0.39, d * 0.34) < -0.35) continue
      place(card, leaf, 0xb5a472, p.x, height(p.x, p.y), p.y, h * 1.64, h, 1, 0, 0, 310, true)
    }
  }
  function limb(p: T.Vector3, q: T.Vector3, r: number) {
    const t = q.clone().sub(p),
      c = p.clone().lerp(q, 0.5)
    place(
      branch,
      wood,
      0x605240,
      c.x,
      c.y,
      c.z,
      r,
      t.length() + r * 0.36,
      r,
      Math.atan2(-t.z, t.x),
      -Math.atan2(Math.hypot(t.x, t.z), t.y),
      525,
    )
  }
  for (const [s, d, h] of [
    [210, -9, 4],
    [218, -11, 5],
    [232, -14, 4],
    [263, -13, 4.6],
    [345, -12, 4],
    [384, -11, 5],
    [414, -12, 7.2],
    [431, -11, 6],
    [456, -12, 4.6],
    [531, -9, 6.4],
    [559, -9, 7],
    [647, -11, 8.3],
    [677, -34.5, 8.3],
    [696, -14, 6.9],
    [742, -10, 6.8],
    [757, -14, 6.5],
    [270, 8, 5.5],
    [296, 11, 6.7],
    [314, 9, 6],
    [319, 12, 8],
    [342, 10, 7],
    [358, 11, 6.5],
    [374, 7, 8],
    [382, 9, 5],
    [392, 13, 6.5],
    [422, 11, 6.7],
    [427, 15, 5.3],
    [434, 9, 7],
    [447, 9, 8],
    [464, 9, 6],
    [502, 10, 5],
    [520, 11, 7],
  ]) {
    const a = onBuffels(s, d),
      p = new T.Vector3(a.x, height(a.x, a.y) - 0.42, a.y)
    const fork = p.clone().add(new T.Vector3(0.44 * rng(), h * 0.39, 0.54 * rng()))
    limb(p, fork, h * 0.061)
    for (let j = 0; j < 12; j++) {
      const theta = 2.4 * j,
        r = h * (0.15 + 0.23 * rng())
      const end = fork
        .clone()
        .add(new T.Vector3(r * Math.cos(theta), h * (0.24 + 0.39 * rng()) - 0.53 * r, r * Math.sin(theta)))
      limb(fork, end, 0.087 + h * 0.013 * rng())
      for (let k = 0; k < 10; k++) {
        const size = h * (0.17 + 0.22 * rng())
        place(
          card,
          crown,
          [0x5c6543, 0x777653, 0x717355, 0x52563e][k % 4],
          end.x + size * (rng() - 0.5),
          end.y - size * 0.54,
          end.z + size * (rng() - 0.5),
          size * 1.56,
          size,
          size * 1.56,
          rng() * 6,
          0.29 * (rng() - 0.5),
          560,
        )
      }
    }
  }
}
