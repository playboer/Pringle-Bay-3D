import * as T from 'three'
import trace from './hangklip-trace.json'
import residential from './residential.json'
import { height } from '../terrain/land'
import { noise, random } from '../terrain/geography'
import type { Palette } from '../materials/world'
import type { Place } from './shops'

// All distances are metres along the OSM centreline from Clarence Drive.
// Positive lateral offsets point right when travelling towards James Avenue.
const nodes = trace.nodes.map(([x, z]) => new T.Vector2(x, z))
const metres = [0]
for (let i = 1; i < nodes.length; i++) metres.push(metres[i - 1] + nodes[i].distanceTo(nodes[i - 1]))
export const routeLength = metres[metres.length - 1]
export function hangklipEdge(id: string, a: T.Vector2, b: T.Vector2) {
  if (!trace.ways.includes(id)) return -1
  const i = nodes.findIndex((p) => p.distanceToSquared(a) < 0.0001)
  return i >= 0 && nodes[i + 1]?.distanceToSquared(b) < 0.0001 ? metres[i] : -1
}
export function atStation(s: number, offset = 0) {
  let i = 1
  while (i < nodes.length - 1 && metres[i] < s) i++
  const dir = nodes[i]
    .clone()
    .sub(nodes[i - 1])
    .normalize()
  return nodes[i - 1]
    .clone()
    .addScaledVector(dir, s - metres[i - 1])
    .add(new T.Vector2(-dir.y, dir.x).multiplyScalar(offset))
}
function bearing(s: number) {
  const dir = atStation(s + 6).sub(atStation(s - 6))
  return Math.atan2(-dir.y, dir.x)
}

// Spatial selection keeps the original sequence of procedural designs intact.
// The two plots with side-street access retain their original foundations
// and aprons. Only their elevations are rebuilt from the Hangklip views.
export function replacedSite(p: T.Vector2) {
  let distance = Infinity,
    along = 0
  for (let i = 1; i < nodes.length; i++) {
    const u = nodes[i]
      .clone()
      .sub(nodes[i - 1])
      .normalize()
    const t = T.MathUtils.clamp(
      p
        .clone()
        .sub(nodes[i - 1])
        .dot(u),
      0,
      metres[i] - metres[i - 1],
    )
    const d = nodes[i - 1].clone().addScaledVector(u, t).distanceTo(p)
    if (d < distance) {
      distance = d
      along = metres[i - 1] + t
    }
  }
  return distance < 40 && along > 0 && along < routeLength - 0.01
}

type Roof = 'hip' | 'gable' | 'mono' | 'flat'
type Finish = 'plaster' | 'facebrick' | 'stonewall' | 'siding'
const chalk = 0xe4e0d3,
  silver = 0xb7b9b5,
  cream = 0xd8c9ad,
  slate = 0x585e63
// Each row is a visible building group. Locations and dimensions estimated
// from adjacent panoramas are not cadastral footprints.
function house(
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
  details: string,
  rotate = 0,
  sharedPlot?: number,
) {
  const p = atStation(s, d)
  let yaw = bearing(s) + rotate
  const shared = sharedPlot === undefined ? undefined : residential.homes[sharedPlot]
  const corners = shared?.map(([x, z]) => new T.Vector2(x, z))
  if (corners) {
    const [a, b, c] = corners
    p.copy(a).lerp(c, 0.5)
    w = a.distanceTo(b)
    depth = b.distanceTo(c)
    yaw = Math.atan2(a.y - b.y, b.x - a.x)
    if (Math.cos(yaw - bearing(s)) < 0) yaw += Math.PI
  }
  const local = (x: number, z: number) =>
    p.clone().add(new T.Vector2(x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)))
  const outline = [
    local(-w / 2, -depth / 2),
    local(w / 2, -depth / 2),
    local(w / 2, depth / 2),
    local(-w / 2, depth / 2),
  ]
  const has = (flag: string) => details.split(' ').includes(flag)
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
    yaw,
    local,
    outline: corners ?? outline,
    sharedPlot,
    has,
    front: has('entry') || has('hall') ? (d > 0 ? 0 : 2) : -1,
    panels: undefined as [number, number, number, number][] | undefined,
  }
}
export const corridor: Record<string, ReturnType<typeof house>> = Object.fromEntries(
  [
    house(123, 9.05, 5.3, 4.2, 1, 'hip', 0.59, 0xe2e2cf, 0x409b73, 'plaster', 'hut'),
    house(299, -32, 14, 11, 2, 'mono', 0.12, 0x95a6a1, 0x587e77, 'siding', 'chimney wall'),
    house(303, 30, 21, 13, 1, 'gable', 0.46, 0xe2d3b6, 0xb6c7a6, 'plaster', 'hall'),
    house(324, -33, 15, 11, 2, 'flat', 0, 0xabbcc5, 0x949fa0, 'siding', 'deck wall'),
    house(346, 30, 12, 10, 1, 'gable', 0.47, 0xac7958, silver, 'facebrick', 'stoep wire'),
    house(352, -31, 16, 10, 1, 'hip', 0.32, 0xc3a68a, 0x948570, 'facebrick', 'stoep gate'),
    house(369, 31, 13, 10, 1, 'gable', 0.28, cream, silver, 'plaster', 'wall'),
    house(380, -33, 11, 10, 1, 'mono', 0.09, 0xb69a77, slate, 'facebrick', 'stoep timber'),
    house(386, 22, 14, 10, 1, 'gable', 0.42, chalk, silver, 'plaster', 'wall'),
    house(411, 29, 14, 11, 1, 'hip', 0.38, 0xb18565, 0x80776a, 'facebrick', 'chimney wall'),
    house(434, 31, 13, 10, 1, 'gable', 0.59, chalk, 0x999e9d, 'plaster', 'wall'),
    house(451, -29, 16, 10, 1, 'gable', 0.34, 0xd6cbbc, 0xb85442, 'plaster', 'stoep wire', 0.13),
    house(454, 31, 14, 12, 1, 'hip', 0.4, 0xc6a587, 0x9c6853, 'plaster', 'tower chimney wall'),
    house(482, -32, 15, 10, 1, 'gable', 0.48, chalk, 0xb6a58f, 'plaster', 'stoep'),
    house(483, 29, 15, 12, 1, 'hip', 0.31, 0xb99c82, 0x928574, 'plaster', 'wall'),
    house(506, 30, 12, 14, 1, 'gable', 0.91, cream, 0x8e9591, 'plaster', 'gableWing wall'),
    house(518, -32, 9.8, 10, 2, 'flat', 0, 0xb8a385, 0x817971, 'facebrick', 'deck wing wire'),
    house(527, 33, 12, 10, 1, 'hip', 0.29, 0xc0cbce, slate, 'siding', 'wall'),
    house(541, -30, 13, 10, 1, 'mono', 0.16, 0xd6cbc1, 0x8f9187, 'siding', 'tower stoep timber'),
    house(560, -31, 13, 10, 2, 'gable', 0.25, 0x665243, 0x527868, 'siding', 'deck timber'),
    house(584, -32, 15.9, 8.6, 1, 'gable', 0.35, chalk, silver, 'siding', 'garage', 0, 287),
    house(603, -31, 14, 10, 1, 'gable', 0.26, chalk, 0xc5bda9, 'plaster', 'white chimney'),
    house(629, 36, 12.1, 9.7, 1, 'gable', 0.31, cream, silver, 'plaster', 'wire', 0, 104),
    house(630, -31, 14, 10, 1, 'flat', 0, 0xb1a089, 0xaca38c, 'stonewall', 'parapet wire'),
    house(681, -32, 13, 10, 2, 'mono', 0.14, 0xe1c9a8, silver, 'plaster', 'deck'),
    house(699, 29, 14, 10, 2, 'gable', 0.29, 0x959fa5, silver, 'siding', 'chimney wire'),
    house(718, 32, 12, 9, 1, 'gable', 0.37, chalk, 0x919491, 'plaster', 'garage'),
    house(729, -31, 13, 10, 2, 'flat', 0, 0xb2997f, 0x95867b, 'stonewall', 'deck'),
    house(752, 33, 13, 10, 1, 'hip', 0.34, 0xe3dbc8, 0x878787, 'plaster', 'stoep arcade'),
    house(754, -33, 17, 10, 2, 'gable', 0.39, 0x88644d, 0xb45a43, 'facebrick', 'deck chimney red', 0.38),
  ].map((item, i) => ['hangklip/' + String(i + 1).padStart(2, '0'), item]),
)

export function hangklipDetails(
  scene: T.Scene,
  standard: Palette['standard'],
  place: Place,
  floors: Map<string, number>,
  ctx: CanvasRenderingContext2D,
) {
  const box = new T.BoxGeometry(),
    plaster = standard('plaster'),
    timber = standard('timber'),
    panel = standard('roof'),
    metal = standard('trim'),
    stone = standard('stonewall')
  const dark = 0x393b3b
  function part(
    p: T.Vector2,
    y: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    tint: number,
    m = metal,
    roll = 0,
  ) {
    place(box, m, tint, p.x, y, p.y, w, h, d, yaw, roll, 650)
  }
  function post(p: T.Vector2, top: number, w: number, d: number, yaw: number, color: number, m = timber) {
    const base = height(p.x, p.y) - 0.32
    part(p, (base + top) / 2, w, top - base, d, yaw, color, m)
  }
  function link(a: T.Vector2, b: T.Vector2, h1: number, h2: number, width: number, tint: number, m = metal) {
    part(
      a.clone().lerp(b, 0.5),
      (h1 + h2) * 0.5,
      Math.hypot(a.distanceTo(b), h2 - h1),
      width,
      width,
      Math.atan2(a.y - b.y, b.x - a.x),
      tint,
      m,
      Math.atan2(h2 - h1, a.distanceTo(b)),
    )
  }
  for (const [id, h] of Object.entries(corridor)) {
    const { local, yaw, w, depth, has, levels } = h
    const side = h.d > 0 ? -1 : 1,
      base = floors.get(id)!
    const front = (x: number, out = 0) => local(x, side * (depth * 0.5 + out))
    const home = (
      x: number,
      out: number,
      y: number,
      width: number,
      high: number,
      deep: number,
      color: number,
      m = metal,
    ) => part(front(x, out), base + y, width, high, deep, yaw, color, m)
    if (has('red')) {
      part(front(0, 1.25), base + 6.1, w + 0.8, 0.18, 3.42, yaw, h.roof, panel)
      home(0, 2.95, 6, w + 0.85, 0.31, 0.12, 0xa74730)
      for (const x of [-0.39, 0, 0.39])
        post(front(x * w, 2.42), base + 6.1, 0.34, 0.34, yaw, h.plaster, standard('facebrick'))
    }
    if (has('arcade')) {
      for (let j = -2; j <= 2; j++) {
        const x = 2.4 * j,
          y = base + 1.36
        post(front(x - 1.2, 4.5), y + 0.99, 0.62, 0.34, yaw, chalk, plaster)
        for (let k = 0; k < 12; k++) {
          const t = ((k + 0.5) * Math.PI) / 12
          part(
            front(x + Math.cos(t), 4.5),
            y + Math.sin(t),
            0.35,
            0.34,
            0.34,
            yaw,
            chalk,
            plaster,
            t + Math.PI / 2,
          )
        }
      }
      post(front(6, 4.5), base + 2.35, 0.62, 0.34, yaw, chalk, plaster)
      home(0, 4.5, 2.49, 12.64, 0.42, 0.35, chalk, plaster)
    }
    if (has('chimney')) {
      const p = local(-w * 0.42, 0)
      post(
        p,
        base + levels * 3.1 + h.pitch * depth * 0.5 + 1.25,
        0.88,
        1.35,
        yaw,
        has('deck') ? 0x97593e : 0xb7a891,
        stone,
      )
    }
    if (has('tower') || has('wing') || has('gableWing')) {
      const tower = has('tower'),
        wing = has('wing')
      const p = local(wing ? -w / 2 - 1.6 : -w * 0.29, side * (depth * 0.5 + 0.9))
      const top = base + (tower ? 5.1 : 3.05)
      post(p, top, 4.3, 3.4, yaw, h.plaster, standard(h.finish))
      part(p, top + 0.09, 4.85, 0.2, 3.9, yaw, h.roof, panel)
      part(
        local(wing ? -w / 2 - 1.6 : -w * 0.29, side * (depth * 0.5 + 2.62)),
        top - 1.22,
        2.7,
        1.12,
        0.075,
        yaw,
        0x41484a,
      )
    }
    if (has('parapet') || h.type === 'flat') {
      home(0, -0.1, levels * 3.1 + 0.24, w, 0.49, 0.24, h.plaster, plaster)
      if (has('parapet'))
        for (let k = -4; k <= 4; k++) home(k * 1.58, -0.12, 3.73, 0.46, 0.58, 0.33, h.plaster, stone)
    }
    if (has('deck') || has('stoep') || has('hall')) {
      const deck = has('deck'),
        hall = has('hall'),
        span = hall ? 9.3 : w * 0.82
      const shade = deck ? 3.08 : 2.81,
        colour = hall ? chalk : 0x674b36
      if (!hall) home(0, 1.16, shade, span + 0.48, 0.19, 2.8, deck ? 0x685142 : h.roof, deck ? timber : panel)
      home(0, 1, 0.02, span + 0.16, 0.2, 2.2, 0x81776b, timber)
      for (const x of [-0.5, -0.166, 0.166, 0.5]) {
        post(
          front(x * span, 2.16),
          base + (hall ? 3.48 : shade),
          hall ? 0.34 : 0.17,
          hall ? 0.34 : 0.17,
          yaw,
          colour,
          hall ? plaster : timber,
        )
      }
      if (deck) {
        for (const y of [3.28, 4.13]) home(0, 2.41, y, span, 0.068, 0.075, dark)
        for (let j = 0; j <= span * 4; j++) home(j / 4 - span * 0.5, 2.41, 3.7, 0.028, 0.89, 0.028, dark)
        for (const end of [-1, 1]) {
          for (const y of [3.28, 4.13]) home(end * span * 0.5, 1.18, y, 0.07, 0.068, 2.42, dark)
          for (let j = 0; j < 10; j++) home(end * span * 0.5, 0.24 * j, 3.7, 0.028, 0.89, 0.028, dark)
        }
        if (has('wing')) {
          for (let j = 0; j < 16; j++)
            home(2.9, 2.68 + j * 0.245, 3.02 - j * 0.19, 1.05, 0.1, 0.27, 0x6b5143, timber)
          for (const x of [2.4, 3.4]) {
            link(front(x, 2.54), front(x, 6.55), base + 3.98, base + 0.93, 0.055, dark)
            link(front(x, 2.54), front(x, 6.55), base + 2.99, base - 0.06, 0.15, dark)
            for (let j = 0; j < 5; j++) home(x, 2.57 + j * 0.98, 3.46 - j * 0.76, 0.045, 1.08, 0.045, dark)
          }
        }
      }
    }
    if (has('garage')) {
      home(1, 0.11, 1.19, 4.45, 2.38, 0.26, 0x776f64, timber)
      for (let k = 1; k < 10; k++) home(1, 0.255, k * 0.23, 4.46, 0.02, 0.035, dark)
    }
    const wire = has('wire'),
      board = has('timber'),
      gate = has('gate'),
      white = has('white') || gate
    if (wire || board || white || has('wall')) {
      const run = (w + 4) / 2,
        offset = 5.1
      const count = gate ? 16 : Math.ceil((run * 2) / (board ? 0.23 : wire ? 2.9 : 1.55))
      for (let i = 0; i <= count; i++) {
        const x = run * ((i * 2) / count - 1),
          p = front(x, offset)
        const y = height(p.x, p.y)
        if (gate && x >= 5 && x < 7.5) continue
        if (wire) {
          post(p, y + 1.05, 0.103, 0.103, yaw, 0x6e604d)
          if (i) {
            const prev = front(x - (2 * run) / count, offset)
            for (const rise of [0.34, 0.68, 0.98])
              link(prev, p, height(prev.x, prev.y) + rise, y + rise, 0.021, dark)
          }
        } else if (i < count) {
          const q = front(x + run / count, offset)
          post(
            q,
            height(q.x, q.y) + (board ? 1.28 : 1.46),
            (2 * run) / count + (board ? -0.012 : 0.012),
            board ? 0.12 : 0.23,
            yaw,
            board ? 0x654735 : white ? chalk : 0x898783,
            board ? timber : plaster,
          )
        }
      }
      if (gate) {
        const gp = front(6.25, offset)
        post(gp, height(gp.x, gp.y) + 1.53, 2.36, 0.17, yaw, 0x35557e, timber)
        for (const x of [5.07, 7.43]) {
          const p = front(x, offset)
          const y = height(p.x, p.y)
          post(p, y + 1.84, 0.42, 0.44, yaw, 0xbeb4a2, stone)
          part(p, y + 1.86, 0.5, 0.08, 0.51, yaw, chalk, plaster)
          if (x > 6) {
            part(front(x, offset + 0.26), y + 1.27, 0.34, 0.25, 0.14, yaw, 0x415052)
            part(front(x, offset + 0.34), y + 1.31, 0.27, 0.027, 0.018, yaw, 0x161818)
          }
        }
      }
    }
    if (has('hall')) {
      // Projecting cross-gable above the recessed community-hall stoep.
      const face = new T.Shape()
      face.moveTo(-6, 3.22)
      face.lineTo(6, 3.22)
      face.lineTo(0, 7.55)
      face.closePath()
      const gable = new T.ExtrudeGeometry(face, { depth: 4.8, bevelEnabled: false })
      const p = front(0, 2.46)
      const mesh = new T.Mesh(gable, standard('plaster', { color: h.plaster }))
      mesh.position.set(p.x, base, p.y)
      mesh.rotation.y = yaw
      mesh.castShadow = mesh.receiveShadow = true
      scene.add(mesh)
      for (const sign of [-1, 1]) {
        part(front(3.03 * sign, -0.22), base + 5.45, 7.73, 0.18, 5.75, yaw, h.roof, panel, -sign * 0.625)
        home(sign * 2.35, 0.19, 1.42, 2.4, 2.74, 0.2, 0x293537)
      }
      makeBoard(
        front(0, 2.49),
        base + 4.45,
        yaw + Math.PI,
        7.15,
        1.58,
        ['Pringle Bay', 'COMMUNITY HALL · GEMEENSKAPSAAL'],
        '#dbd1be',
        '#302e25',
      )
    }
    if (has('hut')) {
      for (let k = -5; k <= 5; k++) home(k * 0.31, 0.075, 1.57, 0.026, 1.37, 0.04, dark)
      home(0, 0.075, 1.56, 3.1, 0.037, 0.04, dark)
      makeBoard(
        local(-w / 2 - 0.04, -1.34),
        base + 1.54,
        yaw - Math.PI / 2,
        0.87,
        1.22,
        ['PRINGLE BAY', 'WATCH'],
        '#f3f1e8',
        '#37577c',
      )
    }
  }
  function makeBoard(
    p: T.Vector2,
    y: number,
    yaw: number,
    w: number,
    h: number,
    lines: string[],
    fill: string,
    ink = 'white',
    round = false,
  ) {
    if (typeof document === 'undefined') return
    const c = document.createElement('canvas')
    c.width = 768
    c.height = Math.round((768 * h) / w)
    const pen = c.getContext('2d')!
    pen.fillStyle = fill
    pen.fillRect(0, 0, c.width, c.height)
    if (round) {
      pen.fillStyle = 'white'
      pen.beginPath()
      pen.arc(384, 384, 313, 0, 2 * Math.PI)
      pen.fill()
    } else if (fill !== '#dbd1be') {
      pen.strokeStyle = ink
      pen.lineWidth = 7
      pen.strokeRect(12, 12, c.width - 24, c.height - 24)
    }
    pen.fillStyle = ink
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    lines.forEach((line, i) => {
      const step = c.height / lines.length
      pen.font = 'bold ' + Math.min(step * 0.76, i ? 96 : 420) + 'px sans-serif'
      pen.fillText(line, 384, step * (i + 0.52), round ? 464 : 715)
    })
    const map = new T.CanvasTexture(c)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    const g = round
      ? new T.CircleGeometry(w / 2, 32)
      : lines[0] === 'STOP'
        ? new T.CircleGeometry(w / 2, 8, Math.PI / 8)
        : new T.PlaneGeometry(w, h)
    const plate = new T.Mesh(g, standard('sign', { map, roughness: 0.72 }))
    plate.position.set(p.x, y, p.y)
    plate.rotation.y = yaw
    plate.name = 'Hangklip · ' + lines[0]
    scene.add(plate)
    if (fill !== '#dbd1be') {
      const back = new T.Mesh(g, standard('trim', { color: 0x707775 }))
      back.position.copy(plate.position)
      back.rotation.y = yaw + Math.PI
      back.translateZ(0.024)
      back.castShadow = true
      scene.add(back)
    }
  }
  function sign(
    s: number,
    d: number,
    w: number,
    h: number,
    lines: string[],
    color: string,
    yaw = bearing(s) - Math.PI / 2,
    ink = 'white',
    round = false,
  ) {
    const p = atStation(s, d),
      y = height(p.x, p.y) + 1.72
    for (const k of w > 1.5 ? [-0.34, 0.34] : [0]) {
      const q = p.clone().add(new T.Vector2(w * k, -0.07).rotateAround(new T.Vector2(), -yaw))
      post(q, y + h * 0.38, 0.074, 0.075, yaw, 0x88877e, metal)
    }
    makeBoard(p, y, yaw, w, h, lines, color, ink, round)
  }
  sign(6, 13.2, 2.54, 1.18, ['←  Pringlebaai', '    Hangklip'], '#12674e', bearing(8) - 2.18)
  const entry = atStation(5.4, 10.3)
  post(entry, height(entry.x, entry.y) + 4.08, 0.134, 0.135, bearing(6), 0x807663)
  sign(7.2, 4.98, 0.83, 0.83, ['STOP'], '#ae2518', bearing(7) + Math.PI / 2)
  sign(24, 6.8, 1.54, 1.04, ['Pringle Bay', 'NATURE AREA'], '#eee9ce', bearing(24) - 1.51, '#355f6c')
  sign(125, -5.7, 1.56, 0.67, ['PRINGLE BAY', '←  VILLAGE'], '#2e6399')
  sign(
    177,
    -4.95,
    1.22,
    0.86,
    ['PRINGLE BAY', 'NEIGHBOURHOOD WATCH'],
    '#efebe1',
    bearing(177) - 1.57,
    '#192633',
  )
  sign(198, -6.3, 1.68, 1.04, ['CONSERVANCY', 'Protect our fynbos'], '#437d69')
  sign(205, -4.96, 0.75, 0.75, ['60'], '#ba2e1b', bearing(205) - Math.PI / 2, '#181b1b', true)
  sign(769, -5.68, 1.77, 0.38, ['←  JAMES AVE'], '#245a8e')
  sign(770.2, -7.8, 1.72, 0.39, ['HANGKLIP RD'], '#245a8e', bearing(770))
  // Small, buried blade markers and the overhead distribution line.
  for (const [s, d] of [
    [117, 4.45],
    [117, -4.45],
    [646, 4.55],
    [731, -4.55],
  ]) {
    const p = atStation(s, d),
      y = height(p.x, p.y)
    post(p, y + 1.1, 0.12, 0.12, bearing(s), 0x373835, metal)
    part(p, y + 0.88, 0.14, 0.42, 0.24, bearing(s), 0xedeae3)
    part(p, y + 0.88, 0.152, 0.103, 0.245, bearing(s), 0xb82d20, metal, 0.7)
  }
  let previous: T.Vector2 | undefined
  for (const s of [367, 416, 465, 516, 567, 618, 670, 721, 771]) {
    const p = atStation(s, 14),
      y = height(p.x, p.y) + 6.55
    post(p, y, 0.171, 0.17, 0, 0x655140)
    part(p, y - 0.25, 1.32, 0.12, 0.11, bearing(s) + Math.PI / 2, 0x614e38, timber)
    if (previous) {
      const a = previous
      const wire = (t: number) => T.MathUtils.lerp(height(a.x, a.y) + 6.48, y - 0.07, t) - 2 * t * (1 - t)
      for (let j = 0; j < 8; j++)
        link(
          a.clone().lerp(p, j / 8),
          a.clone().lerp(p, (j + 1) / 8),
          wire(j / 8),
          wire((j + 1) / 8),
          0.023,
          0x242526,
        )
    }
    previous = p
  }
  for (const s of [177, 182, 187]) {
    const p = atStation(s, -21),
      y = height(p.x, p.y) + 7
    post(p, y, 0.23, 0.22, 0, 0x5d5245)
    for (const h of [0.35, 1.45]) part(p, y - h, 2.05, 0.16, 0.14, bearing(s), 0x453e36)
  }
  // Mask short grass on the open setback at the timber balcony, at the
  // booth and around the hall. No new approaches across the drainage ditch.
  function clear(s: number, d: number, w: number, depth: number) {
    const p = atStation(s, d)
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(-bearing(s))
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = '#020000'
    ctx.fillRect(-w / 2, -depth / 2, w, depth)
    ctx.restore()
  }
  clear(122, 8.7, 16, 10)
  clear(303, 29, 36, 22)
  clear(288, 19.5, 7, 16)
  clear(355, -14, 26, 20)
  clear(519, -14, 24, 21)
  for (let s = 8; s < routeLength; s += 4) clear(s, 0, 5, 10.1)
  surfaces(scene, standard)
}

function surfaces(scene: T.Scene, standard: Palette['standard']) {
  for (const kind of ['sandlot', 'paver', 'verge']) {
    const positions: number[] = [],
      uv: number[] = [],
      indices: number[] = []
    function pad(s0: number, s1: number, d0: number, d1: number, level: number, follow = true) {
      const mid = (s0 + s1) / 2,
        center = atStation(mid),
        theta = bearing(mid)
      const n = Math.ceil((s1 - s0) * 1.6),
        m = Math.ceil((d1 - d0) * 1.6)
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= m; j++) {
          const s = T.MathUtils.lerp(s0, s1, i / n),
            d = T.MathUtils.lerp(d0, d1, j / m)
          const p = follow
            ? atStation(s, d)
            : center.clone().add(new T.Vector2(s - mid, d).rotateAround(new T.Vector2(), -theta))
          const k = positions.length / 3
          positions.push(p.x, height(p.x, p.y) + level, p.y)
          uv.push(i / n, j / m)
          if (i < n && j < m) indices.push(k, k + 1, k + m + 1, k + 1, k + m + 2, k + m + 1)
        }
    }
    if (kind === 'sandlot') {
      for (const [a, b] of [
        [7, 126],
        [140, 223],
        [238, 416],
        [430, 650],
        [665, 768],
      ]) {
        pad(a, b, 2.71, 4.56, 0.057)
        pad(a, b, -4.7, -2.71, 0.057)
      }
      pad(284, 321, 17.8, 39, 0.074, false)
      pad(356.75, 359.75, -26.5, -17, 0.077, false)
      pad(339, 353, 20, 25, 0.076, false)
    } else if (kind === 'paver') {
      pad(123, 130, 3.12, 10, 0.082, false)
      pad(290, 316, 19, 24, 0.084, false)
    } else {
      pad(503, 540, -24, -4.25, 0.046, false)
      pad(112, 129, 3.34, 13, 0.047, false)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(indices)
    g.computeVertexNormals()
    const mesh = new T.Mesh(
      g,
      standard(kind, {
        color: kind === 'verge' ? 0xbca97e : kind === 'paver' ? 0xbb9880 : 0xc2ae90,
        side: T.DoubleSide,
        transparent: kind !== 'paver',
        roughness: 0.93,
      }),
    )
    mesh.name = 'Hangklip ' + kind
    mesh.receiveShadow = true
    mesh.renderOrder = 2
    scene.add(mesh)
  }
}

// Independent sequence and local coordinates keep the habitat change within
// this road reserve. Preserve the two mown clearings and side-road mouths.
export function hangklipScrub(plant: (p: T.Vector2, h: number, lawn: boolean) => void) {
  const rng = random(1884)
  for (let i = 0; i < 12600; i++) {
    const s = 9 + rng() * 762,
      side = rng() < 0.5 ? -1 : 1,
      d = 5.2 + rng() * 14
    if (side > 0 && ((s > 111 && s < 135) || (s > 281 && s < 295 && d > 11))) continue
    const lawn = side < 0 && ((s > 503 && s < 531) || (s > 342 && s < 368))
    const mass = noise(s * 0.085, d * 0.18) + 0.42 * noise(d * 0.61, s * 0.57)
    if (
      (lawn && (rng() > (s < 400 ? 0.38 : 0.12) || (Math.abs(s - 358) < 2 && d > 16))) ||
      (!lawn && mass < -0.36)
    )
      continue
    const low = lawn || d < 6
    const thicket = (s > 550 && s < 657) || (s > 731 && side < 0)
    const h = low ? 0.23 + rng() * 0.45 : (thicket ? 1.34 : 0.83) * (0.68 + 0.86 * rng() + mass * 0.38)
    plant(atStation(s, d * side), h, lawn)
  }
}
