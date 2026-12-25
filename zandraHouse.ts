import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { height } from '../terrain/land'
import type { Palette } from '../materials/world'

type MatKey =
  | 'render'
  | 'parapet'
  | 'slate'
  | 'concrete'
  | 'white'
  | 'frame'
  | 'panel'
  | 'garage'
  | 'deck'
  | 'rafter'
  | 'reed'
  | 'paving'
  | 'terrace'
  | 'iron'
  | 'steel'
  | 'glass'
  | 'winGlass'
  | 'canopy'
  | 'bulb'
  | 'oak'
  | 'braaiTile'
  | 'interior'

function makeRoughcastMap(baseHex: string, grain = 18) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, size, size)
  const img = ctx.getImageData(0, 0, size, size)
  const d = img.data
  let s = 48271
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * grain * 2
    d[i] = Math.max(0, Math.min(255, d[i] + n))
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n))
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n))
  }
  ctx.putImageData(img, 0, 0)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  return tex
}

function makePlankMap(baseHex: string, grooveHex: string, planks = 14) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, size, size)
  let s = 9187
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
  const step = size / planks
  for (let i = 0; i < planks; i++) {
    const shade = Math.round((rand() - 0.5) * 16)
    ctx.fillStyle = shade >= 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`
    ctx.fillRect(0, i * step, size, step)
    ctx.fillStyle = grooveHex
    ctx.fillRect(0, Math.round(i * step), size, 1.5)
  }
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  return tex
}

function makeTileMap(baseHex: string, groutHex: string, grid = 8) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, size, size)
  const step = size / grid
  let s = 3313
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const n = (rand() - 0.5) * 0.1
      ctx.fillStyle = n > 0 ? `rgba(255,255,255,${n})` : `rgba(0,0,0,${-n})`
      ctx.fillRect(x * step, y * step, step, step)
    }
  }
  ctx.strokeStyle = groutHex
  ctx.lineWidth = 2
  for (let i = 0; i <= grid; i++) {
    const p = i * step
    ctx.beginPath()
    ctx.moveTo(p, 0)
    ctx.lineTo(p, size)
    ctx.moveTo(0, p)
    ctx.lineTo(size, p)
    ctx.stroke()
  }
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  return tex
}

function createHouseMaterials(standard: Palette['standard']): Record<MatKey, T.Material> {
  const roughcast = makeRoughcastMap('#e0dfd6', 14)
  const greenCast = makeRoughcastMap('#4b793b', 14)
  const deckTex = makePlankMap('#848078', '#4d4a44', 10)
  const garageTex = makePlankMap('#6a4c38', '#3c291e', 18)
  const oakTex = makePlankMap('#b07d4f', '#754e2e', 10)
  const tileTex = makeTileMap('#a25033', '#6e3722', 6)
  const terraceTex = makeTileMap('#b8baba', '#8b8e8f', 4)

  return {
    render: standard('plaster', { color: 0xffffff, map: roughcast, roughness: 0.92, metalness: 0 }),
    parapet: standard('plaster', { color: 0xffffff, map: greenCast, roughness: 0.88, metalness: 0 }),
    slate: standard('roof', { color: 0x565354, roughness: 0.66, metalness: 0.18 }),
    concrete: standard('concrete', { color: 0xd0d2c8, roughness: 0.92, metalness: 0 }),
    white: standard('trim', { color: 0xf7f6f1, roughness: 0.45, metalness: 0 }),
    frame: standard('timber', { color: 0x623728, roughness: 0.56, metalness: 0 }),
    panel: standard('timber', { color: 0x7e4d36, roughness: 0.54, metalness: 0 }),
    garage: standard('timber', { color: 0xffffff, map: garageTex, roughness: 0.58, metalness: 0 }),
    deck: standard('timber', { color: 0xffffff, map: deckTex, roughness: 0.88, metalness: 0 }),
    rafter: standard('timber', { color: 0x766c57, roughness: 0.86, metalness: 0 }),
    reed: standard('timber', { color: 0x867a64, roughness: 0.94, metalness: 0 }),
    paving: standard('concrete', { color: 0xb1ada2, roughness: 0.92, metalness: 0 }),
    terrace: standard('concrete', { color: 0xffffff, map: terraceTex, roughness: 0.82, metalness: 0 }),
    iron: standard('trim', { color: 0x2d2d30, roughness: 0.52, metalness: 0.45 }),
    steel: standard('trim', { color: 0xcfd3d8, roughness: 0.3, metalness: 0.78 }),
    glass: new T.MeshStandardMaterial({
      color: 0x8fb0c2,
      roughness: 0.08,
      metalness: 0.16,
      transparent: true,
      opacity: 0.24,
      side: T.DoubleSide,
      depthWrite: false,
    }),
    winGlass: new T.MeshStandardMaterial({
      color: 0x243642,
      roughness: 0.08,
      metalness: 0.28,
      transparent: true,
      opacity: 0.62,
      side: T.DoubleSide,
      depthWrite: false,
    }),
    canopy: new T.MeshStandardMaterial({
      color: 0x555b5f,
      roughness: 0.25,
      metalness: 0.2,
      transparent: true,
      opacity: 0.62,
      side: T.DoubleSide,
    }),
    bulb: new T.MeshStandardMaterial({
      color: 0xfff7df,
      emissive: 0xffd28a,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
    oak: standard('timber', { color: 0xffffff, map: oakTex, roughness: 0.55, metalness: 0 }),
    braaiTile: standard('concrete', { color: 0xffffff, map: tileTex, roughness: 0.65, metalness: 0 }),
    interior: standard('plaster', { color: 0xcfcac0, roughness: 0.9, metalness: 0 }),
  }
}

const PLANAR_UV_SCALE: Partial<Record<MatKey, [number, number]>> = {
  render: [0.38, 0.38],
  parapet: [0.38, 0.38],
  deck: [0.42, 0.62],
  terrace: [0.42, 0.42],
  braaiTile: [0.46, 0.46],
  oak: [0.45, 0.45],
  paving: [0.4, 0.4],
  concrete: [0.4, 0.4],
}

function applyPlanarUVs(g: T.BufferGeometry, su: number, sv: number) {
  const pos = g.attributes.position
  const norm = g.attributes.normal
  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ax = Math.abs(norm.getX(i))
    const ay = Math.abs(norm.getY(i))
    let u: number
    let v: number
    if (ay >= 0.5) {
      u = x * su
      v = z * sv
    } else if (ax >= 0.5) {
      u = z * su
      v = y * sv
    } else {
      u = x * su
      v = y * sv
    }
    uvs[i * 2] = u
    uvs[i * 2 + 1] = v
  }
  g.setAttribute('uv', new T.BufferAttribute(uvs, 2))
}

type GapSpec = [mid: number, span: number, sill?: number, top?: number, type?: string]

// Exact exterior + visible interior architecture ported from House 3D walkaround (upgraded layout).
// Local coordinates: X = 0..13.5 m (garage/2-storey on X=0..8.94, green-parapet terrace on X=8.94..13.5),
// Z = 0..8.45 m (rear at Z=0, front veranda/deck/steps at Z=8.45..12.24), Y = 0 is ground-floor slab top
// (ground/lawn sits at Y = -0.49 m).
export function buildZandraCustomHouse(
  scene: T.Scene,
  standard: Palette['standard'],
  anchor: T.Vector2,
  rotY: number,
) {
  const cosR = Math.cos(rotY)
  const sinR = Math.sin(rotY)
  const toWorld = (lx: number, lz: number) => ({
    x: anchor.x + lx * cosR + lz * sinR,
    z: anchor.y - lx * sinR + lz * cosR,
  })
  const sampleH = (lx: number, lz: number) => {
    const w = toWorld(lx, lz)
    return height(w.x, w.z)
  }

  // Anchor ground-floor slab naturally to the sloped Zandra plot:
  // keep the front veranda ~0.49 m above the front lawn (matching house.js),
  // while guaranteeing the highest building corner & rear kitchen threshold stay above soil.
  const frontAvg = (sampleH(1.82, 12.1) + sampleH(8.28, 12.24) + sampleH(13.2, 11.32)) / 3
  const maxHouseCorner = Math.max(
    sampleH(0, 0),
    sampleH(13.5, 0),
    sampleH(0, 8.45),
    sampleH(13.5, 8.45),
  )
  const rearDoorH = sampleH(5.43, -0.45)
  const groundY = Math.max(frontAvg + 0.49, maxHouseCorner + 0.24, rearDoorH + 0.28)
  const localGround = (lx: number, lz: number) => sampleH(lx, lz) - groundY

  const buckets = new Map<MatKey, T.BufferGeometry[]>()
  const pushGeo = (kind: MatKey, geo: T.BufferGeometry) => {
    const g = geo.index ? geo.toNonIndexed() : geo
    if (!g.attributes.normal) g.computeVertexNormals()
    const scale = PLANAR_UV_SCALE[kind]
    if (scale) {
      applyPlanarUVs(g, scale[0], scale[1])
    } else if (!g.attributes.uv) {
      const count = g.attributes.position.count
      g.setAttribute('uv', new T.BufferAttribute(new Float32Array(count * 2), 2))
    }
    let list = buckets.get(kind)
    if (!list) buckets.set(kind, (list = []))
    list.push(g)
  }

  let base = 0
  const m4 = new T.Matrix4()
  const eu = new T.Euler()
  const q = new T.Quaternion()
  const pos = new T.Vector3()
  const scl = new T.Vector3()

  function addBox(
    kind: MatKey,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rot: [number, number, number] = [0, 0, 0],
  ) {
    if (Math.min(w, h, d) < 0.0005) return
    const g = new T.BoxGeometry(w, h, d)
    if (rot[0] || rot[1] || rot[2]) {
      eu.set(rot[0], rot[1], rot[2], 'YXZ')
      q.setFromEuler(eu)
      pos.set(x, base + y, z)
      scl.set(1, 1, 1)
      m4.compose(pos, q, scl)
      g.applyMatrix4(m4)
    } else {
      g.translate(x, base + y, z)
    }
    pushGeo(kind, g)
  }

  function addCyl(
    kind: MatKey,
    x: number,
    y: number,
    z: number,
    diamX: number,
    len: number,
    diamZ: number,
    rot: [number, number, number] = [0, 0, 0],
    segs = 12,
  ) {
    const g = new T.CylinderGeometry(0.5, 0.5, 1, segs)
    g.scale(diamX, len, diamZ)
    eu.set(rot[0], rot[1], rot[2], 'YXZ')
    q.setFromEuler(eu)
    pos.set(x, base + y, z)
    scl.set(1, 1, 1)
    m4.compose(pos, q, scl)
    g.applyMatrix4(m4)
    pushGeo(kind, g)
  }

  function addSphere(kind: MatKey, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    const g = new T.SphereGeometry(0.5, 10, 8)
    g.scale(sx, sy, sz)
    g.translate(x, base + y, z)
    pushGeo(kind, g)
  }

  function addGable(kind: MatKey, x: number, y: number, z: number, w: number, h: number, d: number) {
    const shape = new T.Shape()
    shape.moveTo(-0.5, -0.5)
    shape.lineTo(0, 0.5)
    shape.lineTo(0.5, -0.5)
    const g = new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
    g.translate(0, 0, -0.5)
    g.scale(w, h, d)
    g.translate(x, base + y, z)
    pushGeo(kind, g)
  }

  function slab(kind: MatKey, left: number, right: number, back: number, front: number, top = 0, thickness = 0.105) {
    addBox(kind, (left + right) / 2, top - thickness / 2, (back + front) / 2, right - left, thickness, front - back)
  }

  const level = 2.88
  const wallH = 2.67
  const entrance = 8.28
  const glassWall = 8.94
  const opening = 4.18
  const kitchenDoor = { x: 5.43, width: 0.87 }
  const frontWindows = [6.43, 11.32]
  const deckEnd = 11.32

  function wall(
    axis: 'x' | 'z',
    fixed: number,
    start: number,
    end: number,
    gaps: GapSpec[] = [],
    kind: MatKey = 'render',
    tall = wallH,
  ) {
    const horizontal = axis === 'x'
    function beam(mat: MatKey, from: number, to: number, low: number, high: number, thick = 0.16, offset = 0) {
      const mid = (from + to) / 2
      const length = to - from
      if (length < 0.001 || high - low < 0.001) return
      addBox(
        mat,
        horizontal ? mid : fixed + offset,
        (low + high) / 2,
        horizontal ? fixed + offset : mid,
        horizontal ? length : thick,
        high - low,
        horizontal ? thick : length,
      )
    }
    function section(from: number, to: number, low: number, high: number) {
      if (to - from < 0.001 || high - low < 0.001) return
      beam(kind, from, to, low, high)
    }

    let position = start
    for (const [mid, span, sill = 0, top = 2.17, type = 'door'] of gaps) {
      const left = mid - span / 2
      const right = mid + span / 2
      section(position, left, 0, tall)
      section(left, right, 0, sill)
      section(left, right, top, tall)

      if (type === 'open' || type === 'door') {
        if (type === 'door') {
          for (const edge of [left, right]) beam('white', edge - 0.036, edge + 0.036, 0, top, 0.204)
          beam('white', left - 0.038, right + 0.038, top - 0.04, top + 0.038, 0.204)
        }
      } else {
        for (const edge of [left, right]) beam('frame', edge - 0.028, edge + 0.028, sill, top, 0.095)
        for (const edge of [sill, top]) beam('frame', left, right, edge - 0.027, edge + 0.027, 0.095)

        if (type === 'front') {
          // Glazed timber front door + handle + warm porch sconce above
          for (const off of [-0.374, 0.374]) addBox('panel', mid + off, 1.061, fixed, 0.098, 2.09, 0.062)
          for (const high of [0.086, 1.031, 2.047]) addBox('panel', mid, high, fixed, 0.656, 0.117, 0.062)
          for (const high of [0.557, 1.54]) addBox('winGlass', mid, high, fixed, 0.661, 0.91, 0.012)
          addBox('steel', mid + 0.347, 1.041, fixed, 0.139, 0.04, 0.165)
          addBox('iron', mid, 2.36, fixed + 0.13, 0.162, 0.129, 0.159)
          addSphere('bulb', mid, 2.297, fixed + 0.14, 0.112, 0.067, 0.112)
        } else if (type === 'entry') {
          // Wooden kitchen back door
          beam('frame', left + 0.03, right - 0.03, 0.027, top - 0.028, 0.06)
          for (let row = 0; row < 2; row++) beam('panel', left + 0.083, right - 0.083, 0.13 + row, 1 + row, 0.067)
          beam('steel', right - 0.16, right - 0.067, 0.98, 1.02, 0.185)
        } else {
          if (sill) beam('white', left - 0.045, right + 0.045, sill - 0.043, sill, 0.26)
          if (type === 'tall') {
            for (const part of [0.335, 0.67])
              beam('frame', left, right, sill + (top - sill) * part - 0.021, sill + (top - sill) * part + 0.021, 0.077)
          } else if (type === 'casement') {
            beam('frame', left + 0.55, left + 0.602, sill, top, 0.089)
            beam('frame', left, left + 0.55, sill + 0.321, sill + 0.375, 0.079)
          } else if (type === 'sash') {
            beam('frame', left, right, sill + (top - sill) * 0.39, sill + (top - sill) * 0.39 + 0.048, 0.075)
          } else if (type === 'pair') {
            beam('frame', mid - 0.024, mid + 0.024, sill, top, 0.08)
          }
          beam('winGlass', left, right, sill, top, 0.01)
        }
      }
      position = right
    }
    section(position, end, 0, tall)
  }

  const across = (z: number, s: number, e: number, g: GapSpec[] = [], k: MatKey = 'render', t = wallH) =>
    wall('x', z, s, e, g, k, t)
  const along = (x: number, s: number, e: number, g: GapSpec[] = [], k: MatKey = 'render', t = wallH) =>
    wall('z', x, s, e, g, k, t)

  // --- GROUND FLOOR (base = 0) ---
  // Plinth & foundation skirt extending down to -1.65 m so zero gap on sloped terrain
  addBox('render', 6.75, -0.825, 4.225, 13.643, 1.65, 8.594)
  // Visible interior ground floors & backing partitions (so glass windows show natural warm room depth)
  slab('oak', 4.55, 13.45, 0.05, 8.4, 0, 0.09)
  slab('interior', 0.05, 4.55, 0.05, 8.4, 0, 0.09)
  slab('interior', 0.05, 13.45, 0.05, 8.4, level - 0.05, 0.14)
  // Key interior dividers visible through windows
  along(4.55, 0.08, 8.38, [[6.25, 4.15, 0, 2.31, 'open']], 'interior')
  across(3.8, 4.55, 13.42, [[6.05, 2.21, 0, 2.24, 'open'], [8.05, 1.18, 0, 2.24, 'open']], 'interior')

  // Corner wood-burning stove & flue visible through living-room windows
  addCyl('iron', 12.79, 0.03, 4.51, 1.18, 0.06, 1.18)
  addBox('iron', 12.79, 0.485, 4.51, 0.55, 0.72, 0.42, [0, -Math.PI / 4, 0])
  addCyl('iron', 12.79, 1.68, 4.51, 0.15, 1.72, 0.15)

  // Mid-floor horizontal slab stringcourse band (y = 2.774)
  for (const z of [0, 8.45]) addBox('render', 6.75, 2.774, z, 13.66, 0.22, 0.17)
  for (const x of [0, 13.5]) addBox('render', x, 2.774, 4.225, 0.17, 0.22, 8.46)

  // Ground-floor exterior walls
  across(8.45, 0, 3.25, [[1.84, 2.43, 0, 2.2, 'open']])
  across(8.45, 3.25, 13.5, [
    [frontWindows[0], 0.84, 0.4, 2.106, 'tall'],
    [entrance, 0.882, 0, 2.13, 'front'],
    [frontWindows[1], 0.89, 0.4, 2.106, 'tall'],
  ])
  // Slatted dark walnut timber garage door (19 horizontal slats + recessed backing)
  addBox('iron', 1.84, 1.1, 8.405, 2.46, 2.2, 0.03)
  addBox('garage', 1.84, 1.1, 8.445, 2.44, 2.19, 0.045)

  // East ground wall (x = 0) — upgraded layout omits the [6.34, 1.08] window
  along(0, 0, 8.45, [[2.35, 1.08, 1.33, 2.1, 'pair']])
  // West ground wall (x = 13.5) + wrought-iron burglar bars on front-west window
  along(13.5, 0, 8.45, [
    [1.95, 1.18, 0.86, 2.14, 'sash'],
    [6.33, 1.15, 0.48, 2.25, 'sash'],
  ])
  for (let bar = -3; bar <= 3; bar++) {
    addBox('iron', 13.44, 1.366, 6.33 + bar * 0.154, 0.014, 1.72, 0.014)
  }

  // Rear ground wall (z = 0)
  across(0, 0, 4.55, [[1.97, 0.99, 1.48, 2.13, 'pair']])
  across(0, 4.55, 7.38, [
    [kitchenDoor.x, kitchenDoor.width, 0, 2.14, 'entry'],
    [6.39, 0.994, 1.5, 2.14, 'fixed'],
  ])
  across(0, 7.38, 9.65, [[8.28, 1.18, 1.48, 2.13, 'pair']])
  across(0, 9.65, 13.5, [[11.58, 1, 1.49, 2.14, 'fixed']])

  // Rear kitchen curved dark canopy awning + brackets + rear paving + pipes
  for (let i = 0; i < 10; i++) {
    const t = (i + 0.5) / 10
    const z = -0.065 - t * 0.94
    const y = 2.432 - 0.196 * t * t
    const pitch = -Math.atan((0.392 * t) / 0.94)
    addBox('canopy', 5.43, y, z, 1.55, 0.016, 0.108, [pitch, 0, 0])
    for (const x of [4.69, 6.17]) addBox('iron', x, y - 0.025, z, 0.041, 0.042, 0.108, [pitch, 0, 0])
  }
  for (const x of [4.69, 6.17]) {
    addBox('iron', x, 2.226, -0.101, 0.05, 0.395, 0.046)
    addBox('iron', x, 2.223, -0.368, 0.036, 0.037, 0.65, [0.504, 0, 0])
  }
  addBox('iron', 5.43, 2.219, -0.999, 1.54, 0.031, 0.031)
  addBox('iron', 5.43, 2.57, -0.159, 0.12, 0.09, 0.151)
  // Rear concrete doorstep & rear apron strip grounded to local terrain
  const rearStepGround = Math.min(localGround(4.35, -1.07), localGround(7.27, -1.07))
  const rearStepTop = Math.max(-0.16, localGround(5.43, -0.5) + 0.1)
  slab('paving', 4.35, 7.27, -1.07, 0, rearStepTop, rearStepTop - rearStepGround + 0.45)
  const rearApronGround = Math.min(localGround(4.05, -0.45), localGround(9.63, -0.45))
  const rearApronTop = Math.max(rearApronGround + 0.08, localGround(7.8, -0.3) + 0.06)
  slab('paving', 4.05, 9.63, -0.45, 0, rearApronTop, rearApronTop - rearApronGround + 0.45)

  // Rear vertical plumbing pipes with wall-entry elbows & brackets grounded into soil
  for (const [x, top] of [
    [9.29, 2.86],
    [9.7, 1.04],
    [7.57, 4.47],
    [7.13, 3.88],
  ]) {
    const r = x === 7.57 ? 0.089 : 0.057
    const bot = localGround(x, -0.14) - 0.35
    addCyl('white', x, (top + bot) / 2, -0.14, r, top - bot, r, [0, 0, 0], 8)
    // Horizontal elbow connecting top of pipe cleanly into rear wall (z = 0)
    addCyl('white', x, top - r * 0.45, -0.06, r, 0.19, r, [Math.PI / 2, 0, 0], 8)
    // Mid-height wall clamp collar
    if (top > 1.8) {
      addBox('iron', x, top * 0.5, -0.08, r * 1.3, 0.035, 0.16)
    }
  }

  // West exterior downpipes, grounded concrete run-outs & stainless steel fireplace chimney flue
  for (const z of [0.42, 3.42]) {
    const runGround = localGround(14.14, z)
    const elbowY = runGround + 0.135
    const pipeTop = 2.605
    addCyl('white', 13.688, (pipeTop + elbowY) / 2, z, 0.095, pipeTop - elbowY, 0.095, [0, 0, 0], 8)
    addCyl('white', 13.626, 2.599, z, 0.096, 0.184, 0.096, [0, 0, Math.PI / 2], 8)
    addCyl('white', 13.753, elbowY, z, 0.096, 0.184, 0.096, [0, 0, Math.PI / 2], 8)
    // Concrete splash channel resting flush on the soil (solid underside buried into slope)
    const chanTop = runGround + 0.065
    addBox('paving', 14.143, chanTop - 0.18, z, 0.786, 0.36, 0.184)
  }
  addBox('iron', 13.605, 0.484, 3.085, 0.081, 0.162, 0.128)
  addCyl('steel', 13.803, 1.956, 4.609, 0.19, 0.493, 0.19, [0, 0, Math.PI / 2], 12)
  addCyl('steel', 14.024, 2.595, 4.609, 0.193, 1.433, 0.193, [0, 0, 0], 12)
  for (const y of [3.259, 3.311, 3.363, 3.415]) addCyl('iron', 14.024, y, 4.609, 0.246, 0.034, 0.246, [0, 0, 0], 12)
  addCyl('steel', 13.8, 2.881, 4.609, 0.034, 0.469, 0.034, [0, 0, Math.PI / 2], 8)

  // --- FRONT VERANDA DECK, WIDE STEPS, GROUNDED GARAGE APRON & TIED-REED PERGOLA ---
  const minFrontGround = Math.min(
    localGround(3.25, 11.32),
    localGround(8.28, 12.24),
    localGround(13.5, 11.32),
  )
  slab('deck', 3.25, 13.5, 8.45, deckEnd, -0.026, -0.026 - minFrontGround + 0.5)
  const stepGround = localGround(entrance, 12.24)
  const stepDrop = Math.max(0.32, -0.026 - (stepGround + 0.02))
  const stepCount = stepDrop > 0.62 ? 4 : 3
  const treadD = 0.92 / stepCount
  for (let step = 0; step < stepCount; step++) {
    const top = -0.026 - ((step + 1) / (stepCount + 0.45)) * stepDrop
    slab(
      'deck',
      entrance - 1.33,
      entrance + 1.33,
      deckEnd + step * treadD,
      deckEnd + (step + 1) * treadD,
      top,
      top - stepGround + 0.45,
    )
  }

  // Solid sloped concrete garage driveway apron (extruded wedge meeting gravel driveway flush!)
  const apronStartZ = 8.45
  const apronEndZ = 12.25
  const apronTopStart = -0.02
  const apronTopEnd = localGround(1.815, apronEndZ) + 0.085
  const apronBotY = Math.min(apronTopEnd, localGround(1.815, apronStartZ)) - 0.55
  {
    const rampShape = new T.Shape()
    rampShape.moveTo(apronStartZ, apronBotY)
    rampShape.lineTo(apronEndZ, apronBotY)
    rampShape.lineTo(apronEndZ, apronTopEnd)
    rampShape.lineTo(apronStartZ, apronTopStart)
    rampShape.closePath()
    const wedge = new T.ExtrudeGeometry(rampShape, { depth: 2.87, bevelEnabled: false })
    // ExtrudeGeometry spans shape(x=z, y=y) extruded along +z (0..2.87).
    // rotateY(-PI/2) transforms (sx, sy, sz) -> (-sz, sy, sx): x in [-2.87, 0], y=sy, z=sx (8.45..12.25).
    wedge.rotateY(-Math.PI / 2)
    wedge.translate(1.815 + 2.87 / 2, 0, 0)
    pushGeo('paving', wedge)
  }

  // 4 vertical round timber posts + overhead beams + 2 long cross-beams + 10 rafters
  for (const x of [3.31, 7.33, 9.93, 13.41]) {
    addCyl('rafter', x, 1.301, 11.06, 0.125, 2.66, 0.125, [0, 0, 0], 10)
    addCyl('rafter', x, 2.61, 9.965, 0.12, 3.22, 0.12, [Math.PI / 2, 0, 0], 10)
  }
  for (const z of [8.64, 11.061]) {
    addCyl('rafter', 8.39, 2.498, z, 0.128, 10.36, 0.128, [0, 0, Math.PI / 2], 10)
  }
  for (let i = 0; i < 10; i++) {
    addCyl('rafter', 3.35 + i * 1.122, 2.666, 10.04, 0.068, 3.12, 0.068, [Math.PI / 2, 0, 0], 8)
  }
  // Authentic tied sapling/reed pergola lathe roof (64 slim coastal timber laths casting slatted shade)
  for (let i = 0; i < 64; i++) {
    const z = 8.52 + i * (3.02 / 63)
    const wobble = Math.sin(i * 7.3) * 0.005
    addBox('reed', 8.37, 2.722 + wobble, z, 10.44, 0.028, 0.032)
  }

  // --- UPPER FLOOR (base = level = 2.88 m) ---
  base = level
  // Visible upper braai room terracotta floor + ceiling + pale grey open terrace floor
  slab('braaiTile', 4.55, glassWall, 0.04, 8.41, 0, 0.1)
  slab('terrace', glassWall, 13.5, 0, 8.45, 0, 0.12)
  slab('interior', 0.04, glassWall, 0.04, 8.41, wallH + 0.08, 0.1)
  // Upper braai room interior wall separating bedrooms (x = 4.55)
  along(4.55, 0.04, 8.41, [
    [1.59, 1.35, 1.04, 2.08, 'pair'],
    [3.28, 0.949, 0, 2.17, 'door'],
    [5.68, 1.42, 0.86, 2.11, 'pair'],
  ], 'interior')

  // Upper 2-storey exterior walls (x = 0..8.94)
  across(0, 0, 4.55)
  across(0, 4.55, glassWall, [[6.76, 0.94, 1.18, 2.18, 'sash']])
  across(8.45, 0, 4.55, [[2.41, 1.52, 1.24, 2.135, 'casement']])
  across(8.45, 4.55, glassWall, [[6.95, 0.89, 1.24, 2.12, 'sash']])
  along(0, 0, 8.45, [
    [1.72, 1, 1.4, 2.06, 'pair'],
    [3.26, 0.669, 1.12, 2.09, 'sash'],
  ])

  // Full-width white-framed glass sliding doors connecting braai room to upper terrace (x = 8.94)
  along(glassWall, 0, 8.45, [[4.225, 7.73, 0, 2.27, 'open']])
  const doorEnd = opening + 1.29
  for (const edge of [0.38, 2.94, opening, doorEnd, 8.07]) {
    addBox('white', glassWall, 1.14, edge, 0.127, 2.28, 0.067)
  }
  for (const high of [0.033, 2.255, 2.405]) {
    addBox('white', glassWall, high, 4.225, 0.148, 0.068, 7.78)
  }
  for (const [s, e] of [
    [0.38, opening],
    [doorEnd, 8.07],
  ]) {
    addBox('glass', glassWall, 1.143, (s + e) / 2, 0.014, 2.19, e - s)
  }
  for (const z of [2.94, doorEnd]) addBox('white', glassWall + 0.091, 1.224, z, 0.08, 2.448, 0.073)
  addBox('white', glassWall + 0.081, 2.56, 4.225, 0.149, 0.103, 8.67)

  // Signature Forest-Green Upper Terrace Parapet Walls, Piers & Coping (x = 8.94..13.5)
  across(8.45, glassWall, 13.5, [], 'parapet', 1.05)
  along(13.5, 0, 8.45, [], 'parapet', 1.05)
  for (const x of [10.39, 11.91]) addBox('parapet', x, 0.482, 8.31, 0.16, 0.969, 0.174)
  for (const z of [0.12, 2.18, 4.23, 6.3, 8.31]) addBox('parapet', 13.36, 0.482, z, 0.174, 0.969, 0.16)
  addBox('parapet', 11.22, 0.996, 8.328, 4.535, 0.104, 0.12)
  addBox('parapet', 13.313, 0.996, 4.225, 0.087, 0.104, 8.45)
  for (const z of [0.173, 8.277]) addBox('parapet', glassWall + 0.082, 0.519, z, 0.03, 1.04, 0.365)

  // Rear Upper Terrace Timber Posts & 7 Horizontal Steel Wires (z = -0.10)
  for (const x of [9.04, 10.53, 11.97, 13.39]) addBox('rafter', x, 0.361, -0.121, 0.074, 1.369, 0.089)
  for (const high of [0.108, 1.017]) addBox('rafter', 11.21, high, -0.082, 4.503, 0.07, 0.107)
  for (let wire = 1; wire < 8; wire++) addBox('iron', 11.21, 0.11 + wire * 0.113, -0.1, 4.485, 0.01, 0.01)

  // Upper 2-Storey Shallow Pitched Slate Gable Roof + Concrete Bargeboards + White Fascias
  for (const z of [-0.054, 8.504]) {
    addGable('render', glassWall / 2, wallH + 0.301, z, glassWall + 0.141, 0.414, 0.08)
  }
  for (const side of [-1, 1]) {
    const x = glassWall / 2 + side * 2.31
    addBox('slate', x, wallH + 0.308, 4.225, 4.71, 0.08, 8.82, [0, 0, -side * 0.089])
    for (const z of [-0.17, 8.62]) {
      addBox('concrete', x, wallH + 0.308, z, 4.71, 0.152, 0.086, [0, 0, -side * 0.089])
    }
  }
  for (const x of [-0.15, glassWall + 0.15]) {
    addBox('white', x, wallH + 0.084, 4.225, 0.124, 0.14, 8.82)
  }

  // Built-in Braai Hearth, Sink Counter & Tall External Chimney Flue
  slab('frame', 6, 8.21, 0.08, 0.759, 0.952, 0.064)
  for (const x of [4.81, 5.957, 8.12]) addBox('interior', x, 0.46, 0.398, 0.14, 0.92, 0.645)
  addBox('iron', 5.381, 1.32, 0.41, 1.19, 1, 0.705)
  addBox('iron', 5.381, 2.515, 0.41, 0.45, 1.406, 0.416)
  addBox('iron', 5.381, 3.786, 0.41, 0.312, 1.173, 0.311)
  addBox('iron', 5.381, 4.508, 0.41, 0.476, 0.052, 0.462)
  addBox('iron', 5.381, 4.416, 0.41, 0.16, 0.14, 0.157)

  const mats = createHouseMaterials(standard)
  const group = new T.Group()
  group.name = 'Zandra custom house'
  group.position.set(anchor.x, groundY, anchor.y)
  group.rotation.y = rotY

  for (const [kind, list] of buckets.entries()) {
    const merged = mergeGeometries(list, false)
    for (const g of list) g.dispose()
    if (!merged) continue
    const mesh = new T.Mesh(merged, mats[kind])
    mesh.name = kind === 'slate' ? 'Zandra custom roof' : 'Zandra custom ' + kind
    mesh.castShadow = kind !== 'glass' && kind !== 'winGlass' && kind !== 'bulb'
    mesh.receiveShadow = true
    group.add(mesh)
  }

  scene.add(group)

  // Return outer 2D footprint ring (world Vector2[x, z]) for collider & fynbos exclusion
  const corners: [number, number][] = [
    [-0.1, -0.15],
    [13.6, -0.15],
    [13.6, 11.4],
    [9.65, 11.4],
    [9.65, 12.3],
    [6.9, 12.3],
    [6.9, 11.4],
    [3.2, 11.4],
    [3.2, 8.55],
    [-0.1, 8.55],
  ]
  return corners.map(([lx, lz]) => {
    const w = toWorld(lx, lz)
    return new T.Vector2(w.x, w.z)
  })
}
