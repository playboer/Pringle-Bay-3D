import * as T from 'three'
import type { Palette } from '../materials/world'
import { centrePoint } from '../terrain/centre'
import { surfacing } from './surfacing'
import { height } from '../terrain/land'
import { random } from '../terrain/geography'
import { coastalPalette } from '../materials/coastalPalette'

export type Place = (
  g: T.BufferGeometry,
  m: T.MeshStandardMaterial,
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw: number,
  roll?: number,
  range?: number,
) => void
type Shade = (x: number, z: number, w: number, d: number, theta: number, opacity: number) => void
const half = Math.PI / 2
const east = half + 0.14,
  west = -half + 0.14,
  north = Math.PI + 0.14,
  south = 0.14
const chalk: number = coastalPalette.chalk,
  charcoal: number = coastalPalette.charcoal,
  zinc: number = coastalPalette.roof,
  wood: number = coastalPalette.timber

// A single atlas keeps fine lettering legible without a separate draw call for each shop.
function lettering(scene: T.Scene, standard: Palette['standard']) {
  const atlas = document.createElement('canvas')
  atlas.width = 2048
  atlas.height = 4096
  const pen = atlas.getContext('2d')!
  const verts: number[] = [],
    uv: number[] = [],
    ids: number[] = [],
    labels = new Map<string, number>()
  function label(
    x: number,
    y: number,
    z: number,
    yaw: number,
    text: string,
    w: number,
    h: number,
    bg: string,
    fg: string,
    font: string,
  ) {
    const key = [text, bg, fg, font, w / h].join('|')
    let n = labels.get(key)
    if (n === undefined) {
      n = labels.size
      labels.set(key, n)
      if (n >= 128) throw new Error('Sign atlas capacity reached')
      pen.save()
      pen.translate((n % 4) * 512, Math.floor(n / 4) * 128)
      pen.fillStyle = bg
      pen.fillRect(0, 0, 512, 128)
      pen.fillStyle = fg
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      pen.font = font
      const rows = text.split('|')
      const ratio = (4 * h) / w
      const size = Math.min(
        1.1 / rows.length,
        462 / (Math.max(...rows.map((s) => pen.measureText(s).width)) * ratio),
      )
      pen.translate(256, 66)
      pen.scale(size * ratio, size)
      rows.forEach((s, i) => pen.fillText(s, 0, (i - (rows.length - 1) / 2) * 98))
      pen.restore()
    }
    const k = verts.length / 3
    for (const [i, j] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      verts.push(x + (i - 0.5) * w * Math.cos(yaw), y + (j - 0.5) * h, z - (i - 0.5) * w * Math.sin(yaw))
      uv.push(((n % 4) * 512 + 4 + 504 * i) / 2048, 1 - (Math.floor(n / 4) * 128 + 4 + 120 * (1 - j)) / 4096)
    }
    ids.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  function finish() {
    const map = new T.CanvasTexture(atlas)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 8
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(ids)
    g.computeVertexNormals()
    const mesh = new T.Mesh(
      g,
      standard('sign', { map, emissiveMap: map, emissive: 0x797775, roughness: 0.81 }),
    )
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  return { label, finish }
}

export function shops(
  scene: T.Scene,
  standard: Palette['standard'],
  place: Place,
  shade: Shade,
  ctx: CanvasRenderingContext2D,
  leaf: T.MeshStandardMaterial,
  floors: Map<string, number>,
  blocked: (x: number, z: number) => boolean,
) {
  const { x: ox, z: oz } = centrePoint(0, 0)
  const rng = random(69012)
  const box = new T.BoxGeometry(),
    tube = new T.CylinderGeometry(0.5, 0.5, 1, 12)
  const card = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0)
  const gable = new T.ExtrudeGeometry(
    new T.Shape([new T.Vector2(-0.5, 0), new T.Vector2(0.5, 0), new T.Vector2(0, 1)]),
    { depth: 1, bevelEnabled: false },
  ).translate(0, 0, -0.5)
  const windowGlass = standard('window'),
    wall = standard('plaster', { color: 0xffffff }),
    metal = standard('roof', { color: 0xffffff, roughness: 0.45, metalness: 0.63 })
  const glass = standard('glass', { roughness: 0.135, metalness: 0.38, envMapIntensity: 2.5 })
  const panel = lettering(scene, standard)
  function site(x: number, z: number, angle: number, mapped = '') {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const X = (a: number, b: number) => ox + x + a * c + b * s,
      Z = (a: number, b: number) => oz + z + b * c - a * s
    const base = floors.get(mapped) ?? height(ox + x, oz + z) + 0.14
    function part(
      a: number,
      y: number,
      b: number,
      w: number,
      h: number,
      d: number,
      col: number,
      m = wall,
      rot = 0,
      tilt = 0,
      g: T.BufferGeometry = box,
    ) {
      place(g, m, col, X(a, b), base + y, Z(a, b), w, h, d, angle + rot, tilt, w > 4 || h > 3 ? 1600 : 410)
    }
    function sign(
      a: number,
      y: number,
      b: number,
      w: number,
      h: number,
      text: string,
      bg = '#192126',
      fg = '#fff8e9',
      font = 'bold 84px Arial',
      rot = 0,
    ) {
      part(a, y, b, w, h, 0.08, 0x363532, wall, rot)
      panel.label(
        X(a, b) + Math.sin(angle + rot) * 0.055,
        base + y,
        Z(a, b) + Math.cos(angle + rot) * 0.055,
        angle + rot,
        text,
        w,
        h,
        bg,
        fg,
        font,
      )
    }
    function paving(a: number, b: number, w: number, d: number) {
      ctx.save()
      ctx.translate(X(a, b), Z(a, b))
      ctx.rotate(-angle)
      ctx.fillStyle = '#e65500'
      ctx.fillRect(-w / 2, -d / 2, w, d)
      ctx.restore()
    }
    // Follow the terrain across the entire paved area.
    function forecourt(a: number, b: number, w: number, d: number, colour: number) {
      const p = new T.PlaneGeometry(w, d, Math.ceil(w * 2), Math.ceil(d * 2)).rotateX(-half)
      const positions = p.attributes.position
      for (let i = 0; i < positions.count; i++) {
        const u = positions.getX(i) + a,
          v = positions.getZ(i) + b
        const x = X(u, v),
          z = Z(u, v)
        positions.setXYZ(i, x, height(x, z) + 0.026, z)
      }
      p.computeVertexNormals()
      const mesh = new T.Mesh(p, standard('brick', { color: colour, roughness: 0.93 }))
      mesh.receiveShadow = true
      scene.add(mesh)
    }
    function plant(a: number, b: number, r: number) {
      const xx = X(a, b),
        zz = Z(a, b)
      if (blocked(xx, zz)) return
      place(
        card,
        leaf,
        [0xabac78, 0x7b9152, 0xb38370, 0x9d9b63][Math.floor(rng() * 4)],
        xx,
        height(xx, zz) - 0.06,
        zz,
        r * 1.8,
        r,
        1,
        angle,
        0,
        420,
      )
      shade(xx, zz, r * 1.62, r * 1.21, angle, 0.84)
    }
    function windowBay(
      a: number,
      b: number,
      y: number,
      w: number,
      h: number,
      frame = chalk,
      rot = 0,
      panes = 3,
    ) {
      const C = Math.cos(rot),
        S = Math.sin(rot)
      function layer(
        u: number,
        v: number,
        f: number,
        width: number,
        H: number,
        d: number,
        col: number,
        m = wall,
      ) {
        part(a + u * C + f * S, y + v, b + f * C - u * S, width, H, d, col, m, rot)
      }
      layer(0, 0, 0.027, w + 0.14, h + 0.12, 0.084, 0x161d21)
      for (const k of [-1, 1]) {
        layer(k * (w * 0.5 + 0.041), 0, 0.097, 0.093, h + 0.18, 0.223, frame)
        layer(0, k * (h * 0.5 + 0.049), 0.114, w + 0.19, 0.101, 0.2, frame)
      }
      layer(0, 0, 0.115, w, h, 0.046, 0x50616d, windowGlass)
      for (let k = 1; k < panes; k++) layer(w * (k / panes - 0.5), 0, 0.154, 0.049, h, 0.055, frame)
      layer(0, h * 0.235, 0.16, w, 0.055, 0.046, frame)
      layer(0, -h * 0.5 - 0.06, 0.095, w + 0.27, 0.095, 0.23, frame)
    }
    function shell(w: number, d: number, h: number, col: number, roof: number, rise: number) {
      // The local origin is the centre of the front wall, positive Z faces the street.
      part(0, h * 0.5 - 0.25, -d * 0.5, w, h + 0.5, d, col)
      part(0, -1.46, -d * 0.5, w + 0.14, 3.1, d + 0.14, 0x746c61)
      part(0, h, -d * 0.5, w, rise, d, col, wall, 0, 0, gable)
      const pitch = Math.atan2(rise, w / 2)
      for (const side of [-1, 1]) {
        part(
          side * (w / 4 + 0.08),
          h + rise * 0.5,
          -d / 2,
          (w * 0.5 + 0.46) / Math.cos(pitch),
          0.17,
          d + 0.84,
          roof,
          metal,
          0,
          -side * pitch,
        )
        part(
          side * (w / 4 + 0.08),
          h + rise * 0.5,
          -d / 2 + d * 0.5 + 0.43,
          (w * 0.5 + 0.46) / Math.cos(pitch),
          0.2,
          0.086,
          roof,
          wall,
          0,
          -side * pitch,
        )
        const down = (w * 0.5 + 0.12) * side
        part(down, h - 0.16, -d / 2, 0.19, 0.138, d + 0.62, 0x555b59)
        part(down, h * 0.5, -0.27, 0.107, h + 0.25, 0.107, 0x686c69, wall, 0, 0, tube)
        for (let i = 0; i < Math.floor(d / 4); i++)
          windowBay((side * w) / 2, -2 - i * 4, 1.65, 1.71, 1.5, chalk, side * half)
      }
      part(0, h + rise + 0.08, -d / 2, 0.2, 0.19, d + 0.88, roof)
      shade(X(0, -d / 2), Z(0, -d / 2), w * 0.93, d * 0.94, angle, 0.9)
    }
    function platform(w: number, d: number, b: number, top: number, colour: number) {
      const bottom = Math.min(
        -0.45,
        ...[-1, 1].flatMap((i) =>
          [-1, 1].map(
            (j) => height(X((i * w) / 2, b + (j * d) / 2), Z((i * w) / 2, b + (j * d) / 2)) - base - 0.35,
          ),
        ),
      )
      part(0, (bottom + top) / 2, b, w, top - bottom, d, colour)
    }
    function stairs(b: number, w: number) {
      const drop = base - height(X(0, b), Z(0, b))
      const steps = Math.ceil(drop / 0.18)
      for (let j = 0; j < steps; j++) {
        const z = b + 0.15 + 0.3 * j
        const top = (-drop * j) / steps
        const low = Math.min(top - 0.18, height(X(0, z), Z(0, z)) - base - 0.3)
        part(0, (top + low) / 2, z, w, top - low, 0.31, 0xb1a08c)
      }
    }
    function stoep(w: number, d: number, h: number, col: number, posts: number, deck = wood) {
      platform(w, d, d * 0.5, 0.04, deck)
      part(0, h + 0.22, d * 0.5, d + 0.68, 0.15, w + 0.42, col, metal, half, 0.13)
      part(0, h + 0.22 - d * 0.065, d + 0.28, w + 0.46, 0.21, 0.16, col)
      for (let j = 0; j <= posts; j++)
        part((w - 0.25) * (j / posts - 0.5), h / 2, d - 0.04, 0.15, h, 0.15, deck)
    }
    function table(a: number, b: number, col: number, legs = charcoal) {
      const onDeck = mapped === 'way/1426564288'
      const foot = (x: number, z: number) => (onDeck ? 0.07 : height(X(x, z), Z(x, z)) - base - 0.05)
      const lift = onDeck
        ? 0.07
        : Math.max(foot(a - 1, b - 0.8), foot(a + 1, b - 0.8), foot(a - 1, b + 0.8), foot(a + 1, b + 0.8))
      function support(x: number, z: number, top: number) {
        const y = foot(x, z)
        part(x, (y + top) / 2, z, 0.095, top - y, 0.095, legs)
      }
      for (const i of [-1, 1]) {
        for (const j of [-1, 1]) support(a + i * 0.72, b + j * 0.29, lift + 0.8)
        part(a, lift + 0.44, b + i * 0.66, 1.96, 0.09, 0.32, col)
        for (const j of [-1, 1]) support(a + j * 0.69, b + i * 0.66, lift + 0.44)
      }
      for (let i = -2; i <= 2; i++) part(a, lift + 0.81, b + i * 0.175, 2.03, 0.085, 0.162, col)
    }
    function pots(w: number, b: number) {
      for (const side of [-1, 1]) {
        const a = side * (w * 0.5 - 0.68)
        const soil = height(X(a, b), Z(a, b))
        part(a, soil - base + 0.29, b, 0.86, 0.65, 0.86, 0x92674b, wall, 0, 0, tube)
        for (let i = 0; i < 7; i++)
          place(
            card,
            leaf,
            i % 2 ? 0xadb771 : 0xa97966,
            X(a + rng() * 0.67 - 0.3, b),
            soil + 0.51,
            Z(a, b + rng() * 0.44 - 0.2),
            0.72,
            0.5 + rng() * 0.58,
            1,
            angle,
            0,
            310,
          )
      }
    }
    function solar(w: number, y: number) {
      for (let i = -3; i <= 3; i++) {
        const a = (i * w) / 7
        part(a, y, -1.77, 2.18, 0.095, w / 7 - 0.04, 0x1c3449, glass, half, 0.26)
        part(a, y + 0.048, -1.77, 2.19, 0.03, 0.027, 0xa8b0b5, wall, half, 0.26)
      }
    }
    function car(a: number, b: number, col: number, surface = 0.094) {
      void [a, b, col, surface]
    }
    return {
      part,
      platform,
      stairs,
      sign,
      paving,
      forecourt,
      plant,
      windowBay,
      shell,
      stoep,
      table,
      pots,
      solar,
      car,
    }
  }
  // Central Road, east side. Grey clapboard, reed screening, inset double doors and a solar roof.
  {
    const f = site(-21.04, -51.75, -half + 0.176, 'way/1426564288')
    f.paving(0, 5.4, 17, 11.8)

    for (const k of [-1, 1]) f.windowBay(k * 3.92, 0.01, 1.52, 2.7, 1.67, chalk, 0, 2)
    f.windowBay(0, 0, 1.39, 2.25, 2.57, chalk, 0, 2)
    f.stoep(13.94, 2.55, 3.25, zinc, 3, chalk)
    f.platform(14, 2.73, 3.86, 0.03, wood)
    f.stairs(5.22, 1.83)
    for (let i = 0; i < 33; i++) f.part(0, 0.079, i * 0.157, 13.92, 0.035, 0.148, 0x8f6a4c)
    f.sign(0, 3.08, 2.86, 4.55, 0.51, 'T H E   P R I N G L E')
    for (const k of [-1, 1]) {
      f.sign(
        k * 4.7,
        3.08,
        2.86,
        4.55,
        0.51,
        'V I L L A G E R S   &   V I S I T O R S',
        '#242c31',
        '#f6f5e7',
        '63px Arial',
      )
      f.part(k * 3.89, 0.76, 2.6, 6.02, 1.34, 0.093, 0x796143)
      for (let j = 0; j < 67; j++)
        f.part(
          k * (0.94 + j * 0.089),
          0.75,
          2.69,
          0.078,
          1.36,
          0.08,
          [0xccaf7c, 0xa98451, 0xdbc598, 0xc7a278][j % 4],
          wall,
          0,
          0,
          tube,
        )
      f.part(k * 3.89, 1.46, 2.66, 6.07, 0.12, 0.2, wood)
      f.table(k * 3.34, 3.99, 0x333231)
      for (let j = 0; j < 4; j++) {
        const a = k * (1 + j * 1.92)
        f.part(a, 0.57, 5.18, 0.13, 1.17, 0.13, wood, wall, 0, 0, tube)
        if (j < 3)
          for (let n = 0; n < 8; n++) {
            const t = (n + 0.5) / 8
            f.part(
              a + k * t * 1.92,
              1.01 - 0.18 * Math.sin(t * Math.PI),
              5.18,
              0.26,
              0.039,
              0.039,
              0xd2bb90,
              wall,
              0,
              -k * 0.29 * Math.cos(t * Math.PI),
            )
          }
      }
    }
    f.sign(-5.31, 1.02, 2.76, 2.63, 0.72, 'THE PRINGLE|E A T E R Y')
    f.sign(5.53, 1.02, 2.76, 2.3, 0.63, '← ENTRANCE|VIA DECK', '#f6f2e2', '#20282a')
    f.pots(14.8, 6.1)
    for (const k of [-1, 1]) {
      f.part(3.83 * k, -0.99, 5.53, 4.89, 1.27, 0.47, 0x423a32)
      for (let i = 0; i < 12; i++) f.plant(k * (1.53 + i * 0.41), 5.57, 0.56 + 0.38 * rng())
    }
  }
  // Peak Road at Crescent. Menucha has a steep gable and three dormers overlooking the garden.
  {
    const f = site(65, -5.5, north)
    f.shell(11.7, 23.5, 5.86, 0xefece5, 0x485e71, 4.08)
    f.paving(0, 8, 19, 16)
    for (const a of [-3.12, 0, 3.12]) {
      f.windowBay(a, 0.01, 4.51, 1.36, 2.01, zinc, 0, 1)
      f.windowBay(a, 0.02, 1.48, 2.24, 2.55, 0xede8d9, 0, 4)
    }
    f.sign(0, 6.87, 0.07, 4.73, 0.84, 'M E N U C H A', '#efede6', '#23262b')
    f.sign(0, 7.65, 0.07, 1.58, 0.73, '❧', '#efede6', '#282b28', '74px Georgia')
    f.stoep(12, 2.38, 3.04, 0x4b6172, 4, zinc)
    f.part(-6.94, 2.99, -10.7, 2.85, 0.16, 26.71, 0x496578, metal, 0, 0.1)
    for (let j = 0; j < 8; j++) f.part(-8.16, 1.42, 2 - j * 3.52, 0.14, 3, 0.14, zinc)
    for (const b of [-3.9, -11.55, -19.2]) {
      f.part(-5.85, 4.8, b, 0.54, 2.22, 4.23, chalk)
      f.part(-4.12, 5.82, b, 4.28, 2.44, 3.83, chalk, wall, -half, 0, gable)
      f.windowBay(-6.06, b, 4.73, 1.82, 2.04, zinc, -half, 2)
      for (const k of [-1, 1])
        f.part(-4.1, 7.02, b + k * 1.09, 3.48, 0.14, 4.47, 0x455d74, metal, -half, -k * 0.85)
      for (const i of [-1, 1]) f.windowBay(-5.86, b + i * 1.77, 1.58, 2.28, 2.09, chalk, -half, 4)
      f.table(-9.55, b, wood)
    }
    f.part(-7.16, 3.14, -15.64, 2.88, 0.19, 15.62, wood)
    for (let j = 0; j < 76; j++) f.part(-8.5, 3.66, -7.98 - j * 0.201, 0.066, 1.14, 0.061, 0x563b32)
    f.part(-8.5, 4.24, -15.6, 0.115, 0.097, 15.56, 0x4f332a)
    f.pots(11.5, 2.91)
    for (let i = 0; i < 34; i++) f.plant(-12.6 + rng() * 2.6, 2 - rng() * 27, 0.55 + rng() * 1.46)
    f.sign(
      -10.3,
      1.45,
      4,
      3.75,
      1.26,
      'M E N U C H A|COFFEE & CRAFTS',
      '#547167',
      '#f6f3e8',
      'bold 77px Georgia',
      -0.47,
    )
    for (const i of [-1, 1]) f.part(-10.3 + i * 1.13, 0.58, 4 + i * 0.57, 0.1, 1.5, 0.1, wood)
    f.car(3.68, 6.55, 0xbebbb4)
    f.car(-3.27, 6.8, 0x5c686f)
  }
  function store(
    x: number,
    z: number,
    yaw: number,
    w: number,
    d: number,
    h: number,
    color: number,
    top: number,
    name: string,
    bg: string,
    ink = '#fffcf2',
  ) {
    const mapped: Record<string, string> = {
      'PRINGLE BAY SUPERMARKET': 'way/135881653',
      'THE ANCHOR': 'way/135881653',
      'COUNTRY SHOP': 'way/1426564285',
      'Ticklemouse Country Fare': 'way/1426564283',
      'HANGING ROCK KITCHEN': 'way/1426564287',
    }
    const f = site(x, z, yaw, mapped[name])
    if (!floors.has(mapped[name])) f.shell(w, d, h, color, top, Math.min(2.1, w * 0.145))
    f.paving(0, 3.7, w + 1.8, 8.5)
    f.windowBay(0, 0, 1.34, 1.92, 2.4, charcoal, 0, 2)
    for (const k of [-1, 1]) f.windowBay(k * w * 0.305, 0, 1.56, w * 0.275, 1.82, charcoal)
    f.stoep(w + 0.24, 2.12, 2.98, top, 4, charcoal)
    f.sign(0, 3.63, 0.124, w * 0.86, 1.0, name, bg, ink)
    if (mapped[name]) f.stairs(2.12, 2.8)
    f.pots(w, 2.65)
    return f
  }
  const { pad, line, finish } = surfacing(scene, standard)
  const postMat = standard('timber', { color: 0xffffff }),
    boards = standard('siding', { color: 0xffffff })
  const footing = new T.CylinderGeometry(0.5, 0.5, 1, 12)
  footing.name = 'Plot support'
  const baseAt = (x: number, z: number) => height(ox + x, oz + z)
  function post(x: number, z: number, h: number, d = 0.126, tint = 0x96856c) {
    const floor = baseAt(x, z)
    place(footing, postMat, tint, ox + x, floor + (h - 0.21) / 2, oz + z, d, h + 0.21, d, 0, 0, 340)
  }
  function rail(ax: number, az: number, bx: number, bz: number, count: number, fence = false) {
    const dx = (bx - ax) / count,
      dz = (bz - az) / count
    const yaw = Math.atan2(-dz, dx),
      step = Math.hypot(dx, dz)
    for (let j = 0; j <= count; j++) {
      const x = ax + j * dx,
        z = az + j * dz
      post(x, z, fence ? 1.91 : 0.79, fence ? 0.145 : 0.123, fence ? 0x534c40 : 0xa28c66)
      if (j === count) break
      const a = baseAt(x, z),
        b = baseAt(x + dx, z + dz)
      for (let k = 0; k < (fence ? 18 : 1); k++) {
        const y = (a + b) / 2 + (fence ? 0.146 + 0.098 * k : 0.597)
        place(
          box,
          postMat,
          fence ? [0x71634e, 0x766b5c, 0x665c4a][k % 3] : 0xb29d79,
          ox + x + dx / 2,
          y,
          oz + z + dz / 2,
          Math.hypot(step, b - a) + 0.04,
          fence ? 0.089 : 0.111,
          0.083,
          yaw,
          Math.atan2(b - a, step),
          290,
        )
      }
    }
  }
  const cream = 0xebe8dd,
    slate = 0x565d64,
    ink = 0x343b3c,
    red = 0x963f48
  // Central Road, from the fork to Peak. A white Cape gable faces approaching traffic.
  const deli = site(-51.65, -55.7, Math.PI + 0.085)
  deli.shell(10.75, 16.8, 3.42, 0x59606a, 0xf4f2ec, 3.02)
  for (let i = -1; i <= 1; i++) {
    deli.windowBay(i * 3.23, 0.09, 1.68, 1.46, 1.51, 0xffffff, 0, 4)
    deli.part(i * 3.23, 2.57, 0.18, 1.74, 0.111, 0.34, cream)
  }
  for (const k of [-1, 1]) {
    // Sloping verge boards and curled shoulder above the end wall.
    deli.part(k * 2.63, 5.07, 0.53, 6.27, 0.16, 0.19, cream, wall, 0, -k * 0.515)
    const curl = new T.TorusGeometry(0.445, 0.076, 7, 26, Math.PI * 1.6)
    deli.part(k * 5.33, 3.65, 0.53, 1, 1, 1, cream, wall, 0, k > 0 ? -1.6 : 0.14, curl)
    deli.part(k * 5.39, 1.74, 0.09, 0.105, 3.59, 0.105, ink, wall, 0, 0, tube)
    for (let j = 0; j < 5; j++) deli.part(k * 5.74, 3.44, -1.81 - j * 3.68, 0.15, 0.128, 3.69, cream)
  }
  deli.sign(0, 4.42, 0.14, 4.97, 0.98, 'Lemon + Lime', '#484f55', '#b5da67', 'italic bold 89px Georgia')
  deli.sign(0, 3.43, 0.15, 3.62, 0.49, 'DELI   &   EATERY', '#555b60', '#faf4e5')
  deli.part(-4.6, 4.05, -7, 3, 1.65, 3.53, 0xf0efe8)
  deli.windowBay(-6.12, -7, 4.05, 2.86, 1.38, cream, -half, 5)
  deli.part(-4.24, 5.01, -7, 4.03, 0.139, 3.84, cream, metal, 0, 0.075)
  // Blue estate agency and the Pringle's solar-roofed stoep.
  const chas = site(-21.7, -63.52, west)
  chas.shell(7.91, 8.59, 3.19, 0x777e83, 0x555c65, 1.94)
  chas.windowBay(-0.92, 0, 1.58, 3.52, 1.52, ink)
  chas.windowBay(2.4, 0.02, 1.25, 1.37, 2.46, cream)
  chas.sign(
    0,
    2.94,
    0.19,
    6.8,
    1.04,
    'CHAS EVERITT|INTERNATIONAL PROPERTY GROUP',
    '#204686',
    '#fffdf1',
    '80px Georgia',
  )
  chas.sign(-4.09, 2.71, -3.81, 5.33, 1.21, 'CHAS EVERITT', '#214281', '#ffffff', '84px Georgia', -half)
  chas.part(
    -4.14,
    3.97,
    -3.78,
    1.8,
    1.8,
    0.14,
    0x1e2935,
    wall,
    -half,
    0,
    new T.CylinderGeometry(0.5, 0.5, 1, 32).rotateX(half),
  )
  chas.sign(
    -4.25,
    4.03,
    -3.79,
    1.47,
    0.8,
    'THE PRINGLE|E A T E R Y',
    '#222c37',
    '#f9f8ef',
    '74px Arial',
    -half,
  )
  const panelRoof = site(-21.04, -51.75, -half + 0.176, 'way/1426564288')
  for (let j = -4; j <= 4; j++) {
    panelRoof.part(j * 1.38, 5.58, -3.62, 5.6, 0.095, 1.337, 0x233547, glass, half, Math.atan(0.407))
    panelRoof.part(j * 1.38 + 0.67, 5.62, -3.62, 5.61, 0.059, 0.048, 0xa5adb2, wall, half, Math.atan(0.407))
  }
  // Side return of the deli and the courtyard beyond it.
  for (let i = 0; i < 4; i++) {
    const z = -2.11 - i * 3.94
    deli.part(-5.5, 2.52, z, 0.23, 0.125, 1.99, cream)
    for (const k of [-0.395, 0, 0.395]) deli.part(-5.55, 1.62, z + k, 0.061, 1.49, 0.043, cream)
    deli.part(-5.55, 1.42, z, 0.062, 0.043, 1.68, cream)
  }
  for (let i = 0; i < 3; i++) deli.part(3.23 * (i - 1), 1.49, 0.277, 1.41, 0.043, 0.056, 0xffffff)
  const agency = site(-24.2, -76, west)
  agency.shell(8.11, 6.57, 3.15, 0x3a4142, 0x545658, 1.23)
  agency.windowBay(0, 0, 1.45, 6.24, 2.04, ink, 0, 6)
  agency.sign(
    -4.16,
    2.61,
    -3.34,
    4.74,
    0.94,
    'RE/MAX  •  PRINGLE BAY',
    '#e9e9df',
    '#a3363a',
    'bold 76px Arial',
    -half,
  )
  // Mini Mart and north-facing Peak Road shops flank the intersection.
  const mini = site(-55.7, -14.82, south)
  mini.shell(9.51, 18.68, 5.31, 0xc9baa1, 0x606b71, 2.52)
  mini.part(0, 2.71, -0.02, 9.63, 5.42, 0.18, 0xc3b79a, standard('stonewall'))
  mini.windowBay(0, 0.11, 1.53, 3.71, 2.94, ink, 0, 3)
  mini.sign(0, 4.5, 0.184, 4.76, 1.71, 'Pringle Bay|Mini Mart', '#ad3844')
  mini.part(0, 6.33, 0.12, 0.54, 1.52, 0.16, 0x423e39)
  mini.part(0, 3.13, 0.65, 1.7, 0.13, 4.11, red, metal, half, 0.24)
  for (const k of [-1, 1]) mini.windowBay(k * 3.14, 0.114, 1.7, 1.33, 1.67, ink)
  const market = site(-44.39, -28.7, east)
  market.shell(10.85, 7.55, 4.64, 0xc6b69d, 0x5c676d, 2.91)
  market.stoep(10.87, 1.8, 3.22, slate, 3, ink)
  market.sign(0, 4.28, 0.135, 5.84, 1.04, 'Pringle Bay Mini Mart', '#a83e55')
  market.sign(-3, 2.04, 0.198, 2.83, 0.56, '2KG   ICE   R15', '#eee9d7', '#283946')
  market.windowBay(0, 0.03, 1.52, 3.05, 2.97, ink)
  for (const i of [-1, 1]) market.windowBay(i * 3.4, 0.02, 1.82, 1.55, 1.31, ink)
  mini.sign(
    4.93,
    4.27,
    -2.23,
    3.99,
    0.998,
    'Pringle Bay|Mini Mart',
    '#ab3844',
    '#faf4f0',
    'bold 90px Arial',
    half,
  )
  mini.sign(4.9, 2.82, -2.24, 3.73, 0.598, '2KG   ICE   R15', '#f1ede2', '#2e3544', 'bold 78px Arial', half)
  for (const i of [-1, 1]) {
    mini.part(4.856, 1.87, -6 + i * 1.94, 0.127, 3.92, 0.134, ink)
    mini.part(5.68, 1.94, -6 + i * 1.94, 0.128, 4.02, 0.128, ink)
  }
  mini.part(5.33, 3.89, -6, 2.04, 0.137, 8.44, 0x666765, metal, 0, -0.196)
  const wing = site(-71.7, -12.73, south)
  wing.part(0, 2.54, -4.45, 22.88, 6.14, 9.2, 0xbcad95)
  wing.part(0, 5.86, -4.48, 10.43, 0.175, 23.48, 0x5c6567, metal, half, 0.134)
  for (let i = -2; i < 3; i++) {
    wing.windowBay(i * 4.3, 0.18, 4.21, 3.68, 1.56, ink, 0, 4)
    wing.windowBay(i * 4.3, 0.19, 1.63, 2.4, 2.48, ink)
    wing.part(i * 4.3 + 2.06, 2.74, 0.21, 0.23, 5.69, 0.27, 0xc8bba6)
  }
  const art = site(-36.1, 47, east)
  art.shell(12.11, 14.23, 3.52, 0x859096, 0x777c7d, 1.65)
  art.windowBay(-2.73, 0.02, 1.23, 2.29, 2.45, cream)
  art.sign(1.52, 1.88, 0.14, 2.65, 1.93, 'ART|LAB', '#efeee6', '#262735')
  art.sign(4.33, 1.78, 0.14, 1.74, 1.93, 'MOVIES|STUDIOS', '#efeee6', '#595756')
  const pro = site(-31, 74, east + 0.083)
  pro.part(0, 2.68, -7.5, 21.82, 6.46, 15, 0xf8f7ee)
  pro.part(0, 5.91, -7.5, 22.11, 0.24, 15.24, 0xe4e1d7)
  pro.part(2.67, 3, 0.16, 3.73, 6.51, 0.37, 0xc3b495)
  pro.sign(2.67, 5.17, 0.44, 1.74, 0.67, 'P R O', '#b8ab93', '#534536')
  for (const j of [-8, -3, 7.65])
    for (const k of [1.51, 4.4]) {
      pro.windowBay(j, 0.01, k, 3.47, 1.74, ink, 0, 4)
      if (k > 3) for (let n = 0; n < 3; n++) pro.part(j, 3.44 + n * 0.28, 0.48, 3.7, 0.035, 0.052, ink)
    }
  for (let i = 0; i < 3; i++) {
    pro.windowBay(10.98, -3.64 - i * 3.93, 4.31, 2.56, 1.68, ink, half)
    pro.windowBay(10.98, -3.64 - i * 3.93, 1.67, 2.56, 1.48, ink, half)
  }
  rail(-33, 87, -55, 91, 10, true)
  rail(-55, 91, -68, 90, 6, true)
  rail(-24, 95, -54, 99, 14, true)
  for (const i of [-1, 1]) pro.windowBay(-10.96, -7.5 + 3 * i, 4.12, 3.31, 1.92, ink, -half)
  // Staggered row facing Pass Road, left to right viewed from the street.
  const passYaw = -2.338
  const colors = [0x428dc5, 0xba447a, 0xf2cf62, 0xd57748, 0x68c657]
  for (let j = 0; j < 5; j++) {
    const u = (j - 2) * 6.12 + 2.03
    const shop = site(-90.06 + Math.cos(passYaw) * u, -41.31 - Math.sin(passYaw) * u, passYaw)
    const H = 3.52 + 0.21 * (j % 2)
    shop.part(0, H * 0.5 - 1.32, -4, 6.11, H + 2.64, 8, colors[j], boards)
    shop.part(0, 0.116, 0.041, 6.1, 0.234, 0.084, 0x786958)
    shop.part(-2.96, H / 2, 0.097, 0.082, H, 0.092, cream)
    shop.part(0, H + 0.03, -3.95, 6.18, 0.164, 8.52, cream, metal)
    for (let k = 0; k < 17; k++) shop.part(0, 0.28 + 0.187 * k, 0.015, 6.04, 0.013, 0.028, colors[j], boards)
    shop.part(0, H - 0.23, 0.077, 6.14, 0.087, 0.21, cream)
    shop.windowBay(-0.87, 0.02, 1.23, 1.51, 2.47, j === 4 ? cream : ink, 0, 1)
    shop.part(-0.22, 1.12, 0.242, 0.037, 0.38, 0.048, 0xbdb4a5)
    shop.part(-0.87, 2.56, 0.43, 2.03, 0.115, 0.96, colors[j], boards)
    for (const k of [-1, 1]) {
      shop.part(-0.87 + k * 0.93, 2.76, 0.44, 0.036, 0.039, 0.94, ink, wall, half, -0.44)
      shop.part(2.35 * k, 2.81, 0.221, 0.131, 0.31, 0.257, ink)
    }
    shop.windowBay(1.54, 0.02, 1.68, 2.03, 1.28, cream, 0, 2)
    shop.sign(
      -0.79,
      2.94,
      0.139,
      2.31,
      0.47,
      ['S U S H I', 'STUDIO', 'Pringle Gifts', 'CAFÉ', 'E · G'][j],
      '#333633',
    )
    shop.platform(2.4, 0.82, 0.4, 0.073, 0x95624e)
    shop.stairs(0.85, 2.11)
    if (j === 3 || j === 0) shop.table(1.92, 1.64, 0x705244)
    if (j < 3) {
      for (let k = 0; k <= 24; k++) shop.part(-3 + k * 0.25, H + 0.56, 0.032, 0.024, 1.03, 0.023, cream)
      shop.part(0, H + 1.08, 0.032, 6.13, 0.055, 0.055, cream)
    }
    if (j === 4) {
      shop.part(3.07, H / 2 - 1.33, -4, 0.094, H + 2.65, 8, 0xe3e0d7)
      shop.part(3.12, 0.146, -4, 0.15, 0.315, 8.04, 0x868473)
      shop.part(3.12, H - 0.175, -4, 0.19, 0.133, 8.11, 0xe5e2ce)
      shop.windowBay(3.18, -4, 1.82, 2.82, 1.49, ink, half, 3)
      shop.car(0.03, 3.15, cream, 0.068)
    }
    if (j % 2 === 1) shop.pots(5.75, 0.51)
  }

  const tickle = store(
    17,
    -34,
    south,
    20.5,
    10.6,
    3.75,
    0xf2e7d0,
    0x57666c,
    'Ticklemouse Country Fare',
    '#974536',
  )
  tickle.sign(
    0,
    2.9,
    2.5,
    11,
    0.38,
    'B I S C U I T S     •     B A K E R Y     •     P I E S',
    '#faf3df',
    '#813523',
  )
  tickle.paving(0, 8, 24, 9)
  tickle.car(-6.1, 6.33, 0x365768)
  store(39.6, -33, 0.16, 10.2, 8.22, 3.47, 0x8798a2, zinc, 'COUNTRY SHOP', '#355361')
  const rock = store(-14, -75.2, -2.68, 10, 9.62, 3.84, 0xdbaf7b, 0x525759, 'HANGING ROCK KITCHEN', '#393429')
  rock.table(0, 3.3, wood)
  // Pringle Cove Centre, with the open forecourt between the wings.
  const surf = store(
    -52.35,
    39.9,
    half + 0.18,
    15.5,
    18.8,
    3.93,
    0x80898a,
    0x4c5258,
    'PRINGLE BAY SUPERMARKET',
    '#a72b31',
  )
  surf.paving(0, 12.5, 48, 26.5)
  surf.forecourt(0, 6.5, 27, 13, 0xa49d90)
  for (let i = 0; i < 8; i++) surf.part(-11 + i * 3.1, -0.076, 8, 0.062, 0.022, 5.1, chalk)
  for (const side of [-1, 1]) {
    for (let j = 0; j < 25; j++) surf.part(side * (1.95 + j * 0.15), 0.56, 2.8, 0.1, 1.11, 0.082, chalk)
    for (const y of [0.34, 0.94]) surf.part(side * 3.75, y, 2.75, 3.76, 0.08, 0.08, chalk)
  }
  surf.sign(0, 3.1, 2.52, 4.5, 0.52, 'PRINGLE COVE CENTRE', '#223847')
  surf.sign(5.1, 2.57, 0.34, 4.2, 0.46, 'S U R F   S H O P', '#235b69')
  surf.sign(-5.1, 2.57, 0.34, 4.2, 0.46, 'P H A R M A C Y', '#326353')
  surf.car(-7.1, 7.8, 0xc4c0ba)
  surf.car(6.77, 8.32, 0x4e555b)
  const anchor = store(
    -77.15,
    16.25,
    Math.PI + 0.18,
    16.2,
    19.5,
    3.94,
    0xdfbf8e,
    0x565e63,
    'THE ANCHOR',
    '#fff3df',
    '#a3532c',
  )
  anchor.table(-3.3, 3.56, 0xd6732a)
  anchor.table(2.5, 3.56, 0xe28c37)
  store(-60.2, 59, east, 11.4, 16, 3.76, 0xb6ad9d, zinc, 'HANGKLIP BOTTLE STORE', '#224868')
  // Perpendicular bay paving, transverse bands and planted islands.
  function parking(ax: number, az: number, bx: number, bz: number, k: number, cars: number[], depth = 5.94) {
    const yaw = Math.atan2(bx - ax, bz - az),
      s = Math.sin(yaw),
      c = Math.cos(yaw)
    const length = Math.hypot(bx - ax, bz - az)
    const spot = (a: number, b: number) => [ax + s * a + k * c * b, az + c * a - k * s * b] as const
    const [x, z] = spot(length * 0.5, 3.05 + depth * 0.5)
    pad(x, z, yaw, depth, length, 0xbd9378)
    const [u, v] = spot(length * 0.5, 3.198)
    pad(u, v, yaw, 0.37, length, 0x855d50, 'paver', 0.131)
    const n = Math.floor(length / 2.83)
    for (let j = 0; j < n; j++) {
      const [x, z] = spot((j * length) / n, 3.24 + depth * 0.5)
      pad(x, z, yaw, depth - 0.14, 0.125, 0x986f5c, 'paver', 0.129)
      if (cars.includes(j)) {
        const [px, pz] = spot(((j + 0.5) * length) / n, 6.14)
        site(px, pz, yaw + k * half + (j % 3 === 0 ? Math.PI : 0)).car(
          0,
          0,
          [0xf3f3e7, 0x747f86, 0xbac1c3, 0x323942, 0xe8e5de][j % 5],
        )
      }
    }
  }
  parking(-38.15, -81, -31.86, -26, 1, [1, 2, 4, 6, 8, 10, 13, 15])
  parking(-38.15, -81, -31.86, -26, -1, [4, 10, 14, 15, 17])
  parking(-28.55, 0.1, -17.46, 68, -1, [1, 3, 16, 19], 7.4)
  for (const [x, z] of [
    [-37.87, -81],
    [-34.35, -43.7],
    [-31.6, -22.3],
  ]) {
    pad(x, z, 0.12, 6.68, 1.54, 0xc49267, 'paver', 0.153)
    pad(x - 0.102, z - 0.821, 0.12, 6.71, 0.15, 0x976d57, 'paver', 0.155)
    for (const k of [-1, 1]) {
      const p = site(x + k * 6.54, z - k * 0.78, 0.12)
      pad(x + k * 6.54, z - k * 0.78, 0.12, 5.8, 1.49, 0xd9d1b7, 'sandlot', 0.154)
      for (let q = 0; q < 6; q++) p.plant(-2.22 + 0.86 * q, 0.09, 0.41 + rng() * 0.61)
    }
  }
  line(-52, -5, -117, 4, 12, 0xb9a990, 'sandlot')
  line(-66, 13, -118, 21, 12, 0xc2b49b, 'sandlot')
  line(-116, -16, -64, -70, 7.82, 0xc1ab8a, 'sandlot')
  for (const [x, z] of [
    [-119, -25],
    [-125, -17],
    [-109, -38],
    [-104, -44],
    [-94, -54],
    [-86, -62],
    [-79, -69],
    [-67, -81],
  ]) {
    site(x - 1.7, z - 1.7, rng() > 0.42 ? 0.816 : -0.74).car(0, 0, rng() < 0.5 ? 0xb4babc : 0xe4e3dc, 0.048)
  }
  // Open lawns and white gravel margins at the crossings.
  for (const [ax, az, bx, bz, width] of [
    [-50, -98, -47, -80, 9],
    [-52, -80, -48, -50, 6],
    [-40, 8, -74, 13, 12],
    [-45, -15, -35, -15, 8],
    [-147, -17, -68, -98, 26],
    [-7, 93, -69, 99, 14],
    [3, 6, -19, 5, 13],
    [-131, 2, -112, -16, 9],
  ]) {
    line(ax, az, bx, bz, width, 0x90914d)
  }
  rail(-47, -91, -45.1, -82, 4)
  rail(-38, 1, -61, 4, 9)
  rail(-22, -5, -3, -8, 8)
  for (let i = 0; i < 5; i++) post(-22 - 4 * i, 102 + i * 0.57, 0.74, 0.104)
  for (const [x, z] of [
    [-37, -17],
    [-54, 3.6],
    [-52, -93],
    [-120, -9],
    [24, -23],
  ]) {
    post(x, z, 6.83, 0.199, 0x786247)
    const f = site(x, z, 0.17)
    f.part(0, 6.51, 0, 1.78, 0.112, 0.145, 0x736147, postMat)
    for (const a of [-0.68, 0, 0.68]) f.part(a, 6.66, 0, 0.098, 0.218, 0.098, 0xbac3bc, wall, 0, 0, tube)
  }
  for (const [x, z, yaw] of [
    [-41, 1.88, 2.67],
    [-47.57, -97.34, 2.91],
  ]) {
    const f = site(x, z, yaw)
    for (let j = 0; j < 6; j++)
      f.sign(
        0,
        2.79 - 0.368 * j,
        0,
        2.13,
        0.305,
        ['VILLAGE CENTRE', 'PRINGLE COVE', 'ART LAB', 'BOTTLE STORE', 'MINI MART', 'THE PRINGLE'][j],
        '#244477',
      )
    for (const k of [-1, 1]) post(x + k * 1.11 * Math.cos(yaw), z - k * 1.11 * Math.sin(yaw), 3, 0.069)
  }
  for (const [x, z] of [
    [-130, -24],
    [-15, -19],
    [-42, 6],
  ]) {
    const f = site(x, z, 0.19)
    f.part(0, 0.59, 0, 2.17, 1.37, 0.98, 0x878365)
    f.part(0, 1.32, 0, 2.28, 0.1, 1.07, 0x737355)
    f.part(0, 0.68, 0.513, 0.025, 1.14, 0.018, 0x433e38)
  }
  // Timber-screened stoep and shrubs across the Crescent bend.
  const crescent = site(-46, 84, south)
  crescent.shell(13.48, 12, 5.68, 0xf3f1e6, 0x5c7863, 2.18)
  for (let j = -1; j <= 1; j++)
    for (const h of [1.66, 4.38]) crescent.windowBay(j * 3.87, 0.04, h, 2.51, 1.68, ink)
  for (const [x, z, w, d] of [
    [-40, 122, 111, 13],
    [-81, 111, 38, 11],
    [-54, -80, 9, 5],
    [-5, 4, 16, 6],
    [-15, 23, 7, 19],
    [-110, -68, 27, 7],
    [-56, 86, 14, 4],
  ]) {
    const siteGarden = site(x, z, 0)
    for (let j = 0; j < w * d * 0.31; j++)
      siteGarden.plant((rng() - 0.5) * w, (rng() - 0.5) * d, 0.59 + rng() * 1.65)
  }
  for (let j = -5; j <= 5; j++) {
    const f = site(-95.8 + j * 0.416, -47.18 + j * 0.394, -0.813)
    f.part(0, 0.148, j % 2 ? 0.18 : -0.18, 0.35, 0.071, 0.46, 0x343334)
  }
  // The shop arcade on Peak's south side returns along Central Road.
  // Street-facing planting and small parking bays along Peak Road.
  for (const [x, z, w, d] of [
    [-73, -9, 21, 1.81],
    [-43, -19, 2.16, 12],
    [-70, 12, 22, 2],
    [-15, 42, 5, 17],
    [-57, -58, 8, 1.69],
    [-10, -59, 1.8, 6],
    [-24, 99, 2.2, 1.8],
    [-33, 55, 2.3, 5.6],
  ]) {
    const p = site(x, z, 0)
    pad(x, z, 0.15, w, d, 0x80784a, 'verge', 0.079)
    for (let i = 0; i < Math.ceil(w * d * 0.45); i++)
      p.plant((rng() - 0.5) * w, (rng() - 0.5) * d, 0.45 + rng() * 0.93)
  }
  for (const [x, z] of [
    [-87, -5.1],
    [-93, -3],
    [-102, -2.62],
    [-75, 10],
  ])
    site(x, z, south).car(0, 0, 0xdbd9d1, 0.07)
  const arc = site(-57.8, 12.2, north)
  arc.part(0, 1.31, -5, 22, 4.68, 10, 0x818c91)
  arc.part(0, 3.94, -4.07, 12, 0.18, 22.95, 0x677075, metal, half, 0.105)
  for (let j = -1; j <= 1; j++) {
    arc.windowBay(j * 6.74, 0, 1.48, 5.76, 2.69, 0xb6c3c9, 0, 5)
    arc.sign(
      j * 6.74,
      3.21,
      0.46,
      5.89,
      0.54,
      ['PAM GOLDING', 'THE ANCHOR', 'PRINGLE COVE'][j + 1],
      '#29444d',
    )
    arc.part(j * 6.74 + 2.89, 1.51, 1.37, 0.157, 3.57, 0.168, ink)
  }
  arc.part(0, 3.29, 1.04, 22.33, 0.3, 2.94, 0x62676b, metal)
  const facade = site(-43, 26, east)
  facade.part(0, 1.46, -2.89, 19.24, 4.5, 5.4, 0x909ba2)
  for (let j = -1; j <= 1; j++) {
    facade.windowBay(j * 6.14, 0, 1.54, 4.89, 2.61, ink)
  }
  const craft = site(-4, 49.72, west)
  craft.shell(14.48, 14, 3.16, 0x757979, 0x73777c, 1.98)
  craft.stoep(14.52, 2.07, 2.91, ink, 5, wood)
  for (const j of [-4.3, 0, 4.3]) craft.windowBay(j, 0, 1.35, 3.54, 2.48, ink)
  craft.sign(0, 3.45, 0.095, 3.25, 0.83, 'COUNTRY FARE')
  for (const k of [-1, 1])
    for (let j = 0; j < 5; j++)
      craft.part(k * 3.64, 4.36, -1.24 - j * 1.49, 5.67, 0.095, 1.45, 0x233547, glass, 0, -k * 0.267)
  rail(-30, 93, -55, 95, 12, true)
  rail(-55, 95, -67, 90, 6, true)
  rail(-66, 90, -78, 82, 6, true)
  line(-20, 94, -69, 98, 13.6, 0x95984e)
  for (const [x, z] of [
    [-62, 18],
    [-82, 14],
    [-10, 46],
    [-125, -37],
    [-72, -81],
    [-111, -60],
    [-19, -10],
    [-39, 1],
    [-47, 3],
  ]) {
    const patch = site(x, z, 0)
    for (let j = 0; j < 19; j++) patch.plant(rng() * 5 - 2.5, rng() * 3 - 1.5, 0.45 + rng() * 1.22)
  }
  // Faded STOP paint follows the asphalt, including the slight crown.
  const marking = document.createElement('canvas')
  marking.width = 512
  marking.height = 256
  const brush = marking.getContext('2d')!
  brush.fillStyle = '#eee8d1'
  brush.font = 'bold 187px Arial'
  brush.textAlign = 'center'
  brush.fillText('STOP', 256, 214, 483)
  for (let j = 0; j < 16000; j++) brush.clearRect(rng() * 512, rng() * 256, 1 + rng() * 2, 1 + rng() * 2)
  const markMat = standard('painted', {
    map: new T.CanvasTexture(marking),
    alphaTest: 0.155,
    roughness: 0.94,
    opacity: 0.82,
    transparent: true,
  })
  for (const [x, z, rot] of [
    [-37.1, -5.36, -half + 0.156],
    [-23.5, -10.45, half + 0.156],
    [-29.13, -14.89, Math.PI + 0.14],
    [-30.81, -1.81, 0.14],
  ]) {
    const p = new T.PlaneGeometry(2.36, 1.44, 8, 5).rotateX(-half).rotateY(rot)
    const pos = p.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const a = ox + x + pos.getX(i),
        b = oz + z + pos.getZ(i)
      pos.setXYZ(i, a, height(a, b) + 0.147, b)
    }
    const mesh = new T.Mesh(p, markMat)
    mesh.renderOrder = 7
    mesh.receiveShadow = true
    scene.add(mesh)
    pad(x - 1.13 * Math.sin(rot), z - 1.13 * Math.cos(rot), rot, 2.71, 0.141, 0xd9d6c4, 'painted', 0.149)
  }
  pad(-46.9, -5.34, 0.161, 1.46, 6.76, 0xb48b6b, 'paver', 0.15)
  // Keep the narrow brick shoulder clear outside the row of timber-fronted shops.
  line(-103.65, -31.7, -76.2, -60.07, 1.3, 0xac8068, 'paver', 0.082)
  const meter = site(-116, -41, passYaw + Math.PI)
  meter.part(0, 1, 0, 1.85, 2.27, 1.28, 0x807e61)
  meter.part(0, 2.17, 0, 1.97, 0.112, 1.35, 0x64634c)

  finish()

  const bay = store(29, 88, 2.73, 18.5, 14.8, 4.51, 0xddd9cc, zinc, 'the Bay', '#414447', '#faf0e2')
  bay.part(0, 4.55, -1.85, 8.2, 4.67, 5, 0xe2e0d7)
  bay.sign(0, 5.54, 0.748, 7.3, 1.99, 'the Bay', '#474a50', '#fff8ee', 'italic 80px Georgia')
  bay.sign(0, 4.11, 0.78, 7.3, 0.75, '12', '#45484b')
  bay.table(-3, 4, wood)
  bay.table(3, 4, wood)
  const hook = store(-102, 63, -0.68, 12, 11, 3.58, 0xddd4ba, 0x414a4f, 'HOOK LINE & SINKER', '#16313c')
  hook.table(0, 3.86, wood)
  store(-83, 79, -0.41, 15, 12, 3.84, 0x6f6757, 0x4c5145, 'PERIGATORS', '#39342a')
  for (const [x, z, w, d] of [
    [-115, 30, 26, 21],

    [20, 12, 45, 27],
    [37, 49, 20, 16],
  ]) {
    const f = site(x, z, 0)
    for (let i = 0; i < 32; i++) f.plant((rng() - 0.5) * w, (rng() - 0.5) * d, 0.45 + rng() * 1.23)
  }
  // Paved entrances, roadside posts and gardens on the larger commercial plots.
  const centre = site(0, 0, 0)
  for (const [x, z, w, d] of [
    [-10, -44, 36, 44],
    [13, -29, 45, 24],
    [-60, -21, 52, 27],
    [-63, 44, 46, 60],
    [55, -4, 40, 26],
    [-7, 42, 22, 33],
    [28, 91, 27, 14],
    [-87, 91, 19, 7],
    [-108, 69, 19, 8],
  ])
    centre.paving(x, z, w, d)
  for (const [x, z, w, d, h] of [[28, 60, 11, 16, 3.4]]) {
    const wing = site(x, z, south)
    wing.shell(w, d, h, 0xd7d3c8, zinc, 1.32)
    wing.windowBay(0, 0.01, 1.66, w * 0.58, 1.72, charcoal, 0, 6)
  }
  for (const [x, z, w, d] of [
    [34, -94, 64, 36],
    [-152, 60, 7, 37],

    [50, 28, 12, 52],
    [85, 1, 4, 19],
    [-16, 12, 7, 29],
    [101, 47, 23, 27],

    [-136, -82, 23, 22],

    [-107, 36, 21, 30],
    [15, 22, 27, 32],
    [3, -30, 7, 16],
  ]) {
    const patch = site(x, z, 0)
    for (let i = 0; i < (w * d) / 9; i++)
      patch.plant((rng() - 0.5) * w, (rng() - 0.5) * d, 0.59 + rng() * 1.94)
  }
  for (let i = 0; i < 10; i++) {
    const z = 2 + i * 2.5,
      x = -21 + z * 0.16
    centre.part(x, 0.32, z, 0.15, 0.99, 0.15, wood, wall, 0, 0, tube)
    if (i < 9) centre.part(x + 0.19, 0.74, z + 1.25, 0.11, 0.11, 2.61, wood, wall, 0.16)
  }
  // Roadside fingerboards on the approach to each crossing.
  for (const [x, z, yaw, title, cross] of [
    [-44, -100, east, 'HANGKLIP RD', 'PASS RD'],
    [-24, -1, west, 'PEAK RD', 'CENTRAL RD'],
    [99, -10, south, 'DIAGONAL ST', 'CRESCENT ST'],
    [-7, 102, north, 'CRESCENT ST', 'CENTRAL RD'],
    [-134, 16, south, 'PASS RD', 'PEAK RD'],
  ] as const) {
    const f = site(x, z, yaw)
    f.part(0, 1.28, 0, 0.075, 2.92, 0.075, 0x90989a, metal, 0, 0, tube)
    for (const k of [0, Math.PI]) {
      f.sign(0, 2.69, 0, 1.83, 0.313, title, '#24483c', '#fefefe', 'bold 70px Arial', k)
      f.sign(0, 2.33, 0, 1.83, 0.313, cross, '#24483c', '#fefefe', 'bold 70px Arial', k + half)
    }
  }
  panel.finish()
}
