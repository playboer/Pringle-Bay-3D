import * as T from 'three'
import { height } from '../terrain/land'
import { noise, random } from '../terrain/geography'
import type { Palette } from '../materials/world'
import type { Place } from './shops'
import { buildZandraCustomHouse } from './zandraHouse'

// Trace of the supplied 858 x 1280 map. Fit the image to the two ends
// of way/43165836 (Diana junction and gravel turning head). Coordinates
// below are image pixels so the interpretation can be checked roof by roof.
type Pixel = [number, number]
const origin = new T.Vector2(859.25, -119.06)
const ratio = new T.Vector2(74.75, -2.69)
const direction = new T.Vector2(396 - 19, 557 - 531)
const angle = ratio.angle() - direction.angle()
const metres = ratio.length() / direction.length()
export function onZandra([u, v]: Pixel) {
  const p = new T.Vector2(u - 19, v - 531).multiplyScalar(metres)
  return p.rotateAround(new T.Vector2(), angle).add(origin)
}

function rect(x: number, y: number, w: number, d: number, degrees: number): Pixel[] {
  const a = (degrees * Math.PI) / 180,
    s = Math.sin(a),
    c = Math.cos(a)
  // Trace the walls just inside the visible roof overhang.
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const u = i * (w / 2 - 2),
      v = j * (d / 2 - 2)
    return [x + c * u - s * v, y + s * u + c * v]
  })
}

export type ZandraPlan = {
  walls: Pixel[]
  roof: number
  plaster: number
  type: 'gable' | 'hip' | 'mono'
  pitch: number
  front: number
  panels?: [number, number, number, number][]
  auxiliary?: boolean
}

// Aerial imagery resolves roofs, not floor counts. Use low single-storey
// volumes, with the two smaller rear wings kept on their parent plots.
export const zandra: Record<string, ZandraPlan> = {
  'zandra/corner': {
    walls: [
      [77, 628],
      [118, 631],
      [117, 647],
      [135, 649],
      [132, 679],
      [116, 678],
      [113, 710],
      [72, 706],
      [73, 685],
      [62, 684],
      [63, 663],
      [75, 664],
    ],
    roof: 0xd1ccc1,
    plaster: 0xe6dfd2,
    type: 'mono',
    pitch: 0.06,
    front: 1,
    panels: [
      [88, 661, 20, 20],
      [107, 674, 10, 19],
    ],
  },
  'zandra/ivory': {
    walls: [
      [168, 612],
      [218, 614],
      [219, 627],
      [231, 628],
      [230, 668],
      [165, 668],
    ],
    roof: 0xe1dacc,
    plaster: 0xd9d1bd,
    type: 'gable',
    pitch: 0.28,
    front: 0,
  },
  'zandra/zinc': {
    walls: rect(275, 639, 56, 53, 5),
    roof: 0x939597,
    plaster: 0xe6e2d8,
    type: 'gable',
    pitch: 0.32,
    front: 0,
  },
  'zandra/zinc-annex': {
    walls: rect(305, 692, 35, 40, 7),
    roof: 0x939597,
    plaster: 0xd5cdbb,
    type: 'mono',
    pitch: 0.13,
    front: -1,
    auxiliary: true,
  },
  'zandra/compact': {
    walls: rect(397, 745, 44, 42, -17),
    roof: 0xc1bbb3,
    plaster: 0xeee6d9,
    type: 'mono',
    pitch: 0.12,
    front: 0,
    panels: [[394, 737, 26, 10]],
  },
  'zandra/slate': {
    walls: [
      [417, 647],
      [488, 636],
      [507, 666],
      [427, 688],
    ],
    roof: 0x494952,
    plaster: 0xe9e3d8,
    type: 'gable',
    pitch: 0.41,
    front: 0,
  },
  'zandra/solar': {
    walls: [
      [659, 482],
      [712, 477],
      [717, 521],
      [732, 541],
      [690, 577],
      [659, 541],
    ],
    roof: 0x56565c,
    plaster: 0xc8c2b6,
    type: 'mono',
    pitch: 0.12,
    front: 5,
    panels: [
      [687, 492, 43, 14],
      [685, 520, 32, 27],
      [684, 540, 15, 9],
    ],
  },
  'zandra/terracotta': {
    walls: rect(609, 421, 58, 96, 2),
    roof: 0xb86546,
    plaster: 0xe0c1a1,
    type: 'hip',
    pitch: 0.42,
    front: 3,
  },
  'zandra/terracotta-wing': {
    walls: rect(681, 441, 72, 40, 19),
    roof: 0xbf7052,
    plaster: 0xe0c1a1,
    type: 'gable',
    pitch: 0.35,
    front: -1,
    auxiliary: true,
  },
  'zandra/plum': {
    walls: rect(554, 317, 62, 84, 43),
    roof: 0x6a5565,
    plaster: 0xdad5c8,
    type: 'hip',
    pitch: 0.48,
    front: 2,
  },
}

export function zandraDetails(
  scene: T.Scene,
  standard: Palette['standard'],
  ctx: CanvasRenderingContext2D,
  place: Place,
) {
  const box = new T.BoxGeometry(),
    trim = standard('trim')
  const point = (u: number, v: number) => onZandra([u, v])
  // Closed boundaries protect gardens from the broad fynbos scatter.
  // Leave the northern bank, rear bush and eastern wedge undisturbed.
  function clear(path: Pixel[]) {
    ctx.beginPath()
    for (const pixel of path) {
      const p = onZandra(pixel)
      ctx.lineTo(p.x, p.y)
    }
    // Nonzero exclusion without painting the entire garden as gravel.
    ctx.fillStyle = '#020000'
    ctx.fill()
  }
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  clear([
    [45, 564],
    [256, 579],
    [235, 675],
    [142, 711],
    [40, 723],
  ])
  clear([
    [332, 592],
    [400, 601],
    [436, 770],
    [358, 805],
    [304, 748],
  ])
  clear([
    [420, 610],
    [445, 604],
    [516, 690],
    [440, 748],
  ])
  clear([
    [475, 469],
    [559, 384],
    [586, 389],
    [572, 469],
  ])
  clear([
    [552, 563],
    [626, 510],
    [709, 581],
    [668, 606],
  ])
  ctx.restore()
  const paths: number[] = [],
    lanes: number[] = []
  function crossSections(sections: [T.Vector2, T.Vector2][]) {
    ctx.beginPath()
    for (const [p] of sections) ctx.lineTo(p.x, p.y)
    for (let i = sections.length - 1; i >= 0; i--) {
      const p = sections[i][1]
      ctx.lineTo(p.x, p.y)
    }
    ctx.strokeStyle = ctx.fillStyle = '#ff0000'
    ctx.closePath()
    ctx.lineWidth = 1.4
    ctx.fill()
    ctx.stroke()
    const cols = Math.ceil(Math.max(...sections.map(([a, b]) => a.distanceTo(b))))
    for (let i = 1; i < sections.length; i++) {
      const [a, b] = sections[i - 1],
        [c, d] = sections[i]
      const rows = Math.ceil(Math.max(a.distanceTo(c), b.distanceTo(d)))
      for (let j = 0; j < rows; j++)
        for (let k = 0; k < cols; k++) {
          for (const [r, s] of [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
          ]) {
            const t = (j + r) / rows,
              u = (k + s) / cols
            const left = a.clone().lerp(c, t),
              right = b.clone().lerp(d, t)
            const half = left.distanceTo(right) * 0.5,
              p = left.lerp(right, u)
            paths.push(p.x, height(p.x, p.y) + 0.071, p.y)
            lanes.push((u * 2 - 1) * half, half)
          }
        }
    }
  }
  // Cross sections of the flared gravel head and the individual accesses.
  function strip(a: Pixel, b: Pixel, w: number, d = w) {
    const from = onZandra(a),
      to = onZandra(b)
    const side = new T.Vector2(to.y - from.y, from.x - to.x).normalize()
    crossSections([
      [from.clone().addScaledVector(side, w / 2), from.clone().addScaledVector(side, -w / 2)],
      [to.clone().addScaledVector(side, d / 2), to.clone().addScaledVector(side, -d / 2)],
    ])
  }
  crossSections([
    [point(275, 538), point(275, 566)],
    [point(321, 526), point(314, 577)],
    [point(394, 461), point(372, 598)],
    [point(438, 432), point(423, 605)],
    [point(458, 454), point(441, 579)],
    [point(461, 480), point(448, 530)],
  ])
  strip([127, 542], [139, 659], 3.8, 3)
  strip([220, 548], [220, 624], 3.3)
  strip([311, 553], [284, 615], 4)
  strip([348, 571], [388, 725], 3.35, 2.4)
  strip([409, 573], [458, 646], 3.6)
  strip([430, 494], [659, 485], 3.9)
  strip([432, 492], [521, 381], 4.8, 3.3)
  strip([516, 389], [546, 343], 3.6)
  strip([466, 452], [583, 421], 3.5)
  strip([641, 487], [651, 526], 3.1)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(paths, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(lanes, 2))
  g.computeVertexNormals()
  const drives = new T.Mesh(g, standard('dust', { side: T.DoubleSide, transparent: true, roughness: 0.91 }))
  drives.name = 'Zandra gravel head and drives'
  drives.receiveShadow = true
  drives.renderOrder = 4
  scene.add(drives)

  // Small rectangular pool and stone coping at the Diana corner.
  const centre = point(95, 604)
  const deck =
    Math.max(
      ...rect(95, 604, 44, 34, 5).map((p) => {
        const a = onZandra(p)
        return height(a.x, a.y)
      }),
    ) + 0.1
  const yaw = -angle - (5 * Math.PI) / 180
  place(box, trim, 0xc3b49b, centre.x, deck - 0.43, centre.y, 7.4, 0.86, 5.1, yaw)
  place(
    box,
    standard('pool', { roughness: 0.12 }),
    0x478e91,
    centre.x,
    deck + 0.014,
    centre.y,
    6.3,
    0.028,
    4.05,
    yaw,
  )
  // The dark divisions on the satellite image read as low garden boundaries.
  const wall = standard('stonewall', { roughness: 0.98 })
  for (const [a, b] of [
    [
      [147, 578],
      [139, 704],
    ],
    [
      [239, 581],
      [234, 681],
    ],
    [
      [403, 625],
      [442, 777],
    ],
    [
      [458, 509],
      [451, 601],
    ],
    [
      [451, 601],
      [555, 701],
    ],
    [
      [449, 759],
      [530, 719],
    ],
    [
      [466, 500],
      [634, 497],
    ],
    [
      [460, 531],
      [653, 598],
    ],
    [
      [145, 573],
      [178, 576],
    ],
  ] as [Pixel, Pixel][]) {
    const start = onZandra(a),
      end = onZandra(b),
      n = Math.ceil(start.distanceTo(end) / 1.4)
    for (let j = 0; j < n; j++) {
      const p = start.clone().lerp(end, (j + 0.5) / n)
      place(
        box,
        wall,
        0x756c5b,
        p.x,
        height(p.x, p.y) + 0.21,
        p.y,
        start.distanceTo(end) / n + 0.04,
        0.82,
        0.28,
        Math.atan2(start.y - end.y, end.x - start.x),
        0,
        530,
      )
    }
  }
  // Build the exact custom 3D house on the 2nd Zandra Road plot from Diana Road ('zandra/ivory').
  const customRing = buildZandraCustomHouse(scene, standard, onZandra([229, 668]), Math.PI - angle)
  ctx.beginPath()
  ctx.moveTo(customRing[0].x, customRing[0].y)
  for (const p of customRing) ctx.lineTo(p.x, p.y)
  ctx.closePath()
  ctx.strokeStyle = ctx.fillStyle = '#ff0000'
  ctx.lineWidth = 3
  ctx.fill()
  ctx.stroke()

  return customRing
}

// Additional thickets restricted to the open bank north of Zandra and
// the narrow undeveloped tongue between the two eastern gardens.
export function zandraScrub(plant: (p: T.Vector2, size: number) => void) {
  const rng = random(4297)
  for (let i = 0; i < 1480; i++) {
    const u = 55 + rng() * 402,
      v = 314 + rng() * 213
    if (u < 65 + (516 - v) * 0.21 || v > Math.min(500 + 0.07 * u, 753 - 0.84 * u)) continue
    if (noise(u * 0.036, v * 0.036) + rng() * 0.7 < 0.24) continue
    plant(onZandra([u, v]), 0.43 + 1.12 * rng())
  }
  for (let i = 0; i < 140; i++) {
    const u = 469 + 155 * rng(),
      v = 515 + 58 * rng()
    if (v < 531 + (u - 469) * 0.38) plant(onZandra([u, v]), 0.23 + 0.71 * rng())
  }
}
