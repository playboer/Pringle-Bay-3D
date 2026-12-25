import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { asset } from '../assets'
import type { BuildingCollider } from '../village/OsmBuildings'
import type { RoadSegment } from '../village/OsmRoads'
import type { R44Boundary } from '../controls/r44Boundary'
import { bounds, coastDistance, height } from '../terrain/land'
import { commercial } from '../terrain/centre'

export type BaboonAsset = {
  geometry: T.BufferGeometry
  material: T.MeshStandardMaterial
}

// Load the CC0 sculpted photorealistic baboon GLB once at startup and normalize
// paws to y = 0.00 at true Cape chacma baboon standing scale (~0.72 m tall, +Z forward).
export async function loadBaboonAsset(): Promise<BaboonAsset | null> {
  try {
    const loader = new GLTFLoader()
    const gltf = await loader.loadAsync(asset('wildlife/baboon.glb'))
    let mesh: T.Mesh | null = null
    gltf.scene.traverse((obj) => {
      if (!mesh && (obj as T.Mesh).isMesh && (obj as T.Mesh).geometry) {
        mesh = obj as T.Mesh
      }
    })
    if (!mesh) return null
    const srcMesh = mesh as T.Mesh
    const geometry = srcMesh.geometry.clone()
    geometry.computeBoundingBox()
    const bb = geometry.boundingBox!
    const cx = (bb.min.x + bb.max.x) * 0.5
    const cz = (bb.min.z + bb.max.z) * 0.5
    const rawH = Math.max(0.001, bb.max.y - bb.min.y)
    const normScale = 0.72 / rawH
    geometry.translate(-cx, -bb.min.y, -cz)
    geometry.scale(normScale, normScale, normScale)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()

    const rawMat = Array.isArray(srcMesh.material) ? srcMesh.material[0] : srcMesh.material
    const srcStd = rawMat as T.MeshStandardMaterial | undefined
    // Construct in our local Three.js instance and transfer PBR maps cleanly
    const material = new T.MeshStandardMaterial({
      color: 0xffffff,
      map: srcStd?.map ?? null,
      normalMap: srcStd?.normalMap ?? null,
      normalScale: new T.Vector2(0.85, 0.85),
      roughnessMap: srcStd?.roughnessMap ?? null,
      aoMap: srcStd?.aoMap ?? null,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.45,
    })
    return { geometry, material }
  } catch (err) {
    console.warn('Could not load baboon.glb, falling back to procedural rig:', err)
    return null
  }
}

// ---------------------------------------------------------------------------
// Public types & debug snapshot for automated verification (no HUD/UI markers)
// ---------------------------------------------------------------------------
export type BaboonMode = 'rooftop' | 'mountain'

export type WildlifeOptions = {
  scene: T.Scene
  terrainMesh: T.Mesh | null
  colliders: BuildingCollider[]
  roads: RoadSegment[]
  boundary: R44Boundary
  riverBank: (x: number, z: number) => number
  baboonAsset?: BaboonAsset | null
}

export type BaboonSummary = {
  troopId: number
  role: 'male' | 'female' | 'juvenile'
  x: number
  y: number
  z: number
  roofId?: number
  normalY: number
  state: 'walk' | 'rest'
}

export type TroopSummary = {
  id: number
  mode: BaboonMode
  anchor: { x: number; y: number; z: number }
  count: number
}

export type TortoiseSummary = {
  species: 'angulate' | 'padloper'
  shellLength: number
  x: number
  y: number
  z: number
  normalY: number
  state: 'crawl' | 'pause'
}

export type WildlifeSnapshot = {
  seed: number
  baboonMode: BaboonMode
  troopAnchor: { x: number; y: number; z: number }
  troops: TroopSummary[]
  baboons: BaboonSummary[]
  tortoises: TortoiseSummary[]
}

export type WildlifeSystem = {
  update: (dt: number) => void
  getSnapshot: () => WildlifeSnapshot
  dispose: () => void
}

// ---------------------------------------------------------------------------
// Seeded PRNG (Mulberry32) + fresh non-deterministic default seed
// ---------------------------------------------------------------------------
function hashString32(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h || 0x9e3779b9
}

function resolveSeed(): { seed: number; forcedMode?: BaboonMode } {
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('wildlifeSeed') : null
  if (param && param.trim()) {
    const trimmed = param.trim()
    let forcedMode: BaboonMode | undefined
    if (/^roof/i.test(trimmed)) forcedMode = 'rooftop'
    else if (/^mountain|^mtn|^ridge/i.test(trimmed)) forcedMode = 'mountain'
    const num = Number(trimmed)
    const seed = Number.isFinite(num) && num !== 0 ? num >>> 0 : hashString32(trimmed)
    return { seed, forcedMode }
  }
  let raw = 0
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(2)
    crypto.getRandomValues(buf)
    raw = (buf[0] ^ buf[1] ^ (Date.now() & 0xffffffff)) >>> 0
  } else {
    raw = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)
  }
  return { seed: raw || 0x9e3779b9 }
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------
// Lightweight 2D geometry, spatial queries & exact roof triangle raycasting
// ---------------------------------------------------------------------------
type RoofTri = {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  cx: number
  cy: number
  cz: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  nx: number
  ny: number
  nz: number
}

type SurfaceHit = {
  y: number
  nx: number
  ny: number
  nz: number
}

function pointInRing(x: number, z: number, ring: T.Vector2[]) {
  let inside = false
  const n = ring.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i].x,
      zi = ring[i].y
    const xj = ring[j].x,
      zj = ring[j].y
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function minEdgeDistance(x: number, z: number, ring: T.Vector2[]) {
  let bestD2 = Infinity
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % n]
    const dx = b.x - a.x
    const dz = b.y - a.y
    const len2 = dx * dx + dz * dz
    if (len2 < 1e-10) continue
    let t = ((x - a.x) * dx + (z - a.y) * dz) / len2
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const px = a.x + dx * t - x
    const pz = a.y + dz * t - z
    const d2 = px * px + pz * pz
    if (d2 < bestD2) bestD2 = d2
  }
  return Math.sqrt(bestD2)
}

function ringArea(ring: T.Vector2[]) {
  let area = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y)
  }
  return Math.abs(area) * 0.5
}

// Exact downward vertical ray intersection against a triangle soup (selects highest surface hit).
function raycastRoofDown(x: number, z: number, tris: RoofTri[], out: SurfaceHit): boolean {
  let bestY = -Infinity
  let found = false
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]
    if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue
    // 2D barycentric test in XZ plane
    const v0x = t.cx - t.ax,
      v0z = t.cz - t.az
    const v1x = t.bx - t.ax,
      v1z = t.bz - t.az
    const v2x = x - t.ax,
      v2z = z - t.az
    const dot00 = v0x * v0x + v0z * v0z
    const dot01 = v0x * v1x + v0z * v1z
    const dot02 = v0x * v2x + v0z * v2z
    const dot11 = v1x * v1x + v1z * v1z
    const dot12 = v1x * v2x + v1z * v2z
    const denom = dot00 * dot11 - dot01 * dot01
    if (Math.abs(denom) < 1e-9) continue
    const inv = 1 / denom
    const u = (dot11 * dot02 - dot01 * dot12) * inv
    const v = (dot00 * dot12 - dot01 * dot02) * inv
    if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
      const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay)
      if (y > bestY) {
        bestY = y
        out.y = y
        out.nx = t.nx
        out.ny = t.ny
        out.nz = t.nz
        found = true
      }
    }
  }
  return found
}

function extractRoofTrianglesInBox(
  roofMeshes: T.Mesh[],
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): RoofTri[] {
  const out: RoofTri[] = []
  const pad = 1.2
  const x0 = minX - pad,
    x1 = maxX + pad,
    z0 = minZ - pad,
    z1 = maxZ + pad
  for (const mesh of roofMeshes) {
    const pos = mesh.geometry.attributes.position as T.BufferAttribute | undefined
    if (!pos) continue
    const idx = mesh.geometry.index
    const triCount = idx ? idx.count / 3 : pos.count / 3
    for (let t = 0; t < triCount; t++) {
      const ia = idx ? idx.getX(t * 3) : t * 3
      const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      const ax = pos.getX(ia),
        ay = pos.getY(ia),
        az = pos.getZ(ia)
      const bx = pos.getX(ib),
        by = pos.getY(ib),
        bz = pos.getZ(ib)
      const cx = pos.getX(ic),
        cy = pos.getY(ic),
        cz = pos.getZ(ic)
      const tMinX = Math.min(ax, bx, cx),
        tMaxX = Math.max(ax, bx, cx)
      const tMinZ = Math.min(az, bz, cz),
        tMaxZ = Math.max(az, bz, cz)
      if (tMaxX < x0 || tMinX > x1 || tMaxZ < z0 || tMinZ > z1) continue
      // Compute face normal pointing upward (+Y)
      const e1x = bx - ax,
        e1y = by - ay,
        e1z = bz - az
      const e2x = cx - ax,
        e2y = cy - ay,
        e2z = cz - az
      let nx = e1y * e2z - e1z * e2y
      let ny = e1z * e2x - e1x * e2z
      let nz = e1x * e2y - e1y * e2x
      const len = Math.hypot(nx, ny, nz)
      if (len < 1e-6) continue
      nx /= len
      ny /= len
      nz /= len
      if (ny < 0) {
        nx = -nx
        ny = -ny
        nz = -nz
      }
      if (ny < 0.45) continue // Ignore vertical fascia strips
      out.push({ ax, ay, az, bx, by, bz, cx, cy, cz, minX: tMinX, maxX: tMaxX, minZ: tMinZ, maxZ: tMaxZ, nx, ny, nz })
    }
  }
  return out
}

// Fast exact terrain sample (height + surface normal matching rendered DEM / refined slope triangles).
function sampleTerrainSurface(x: number, z: number, out: SurfaceHit) {
  const y = height(x, z)
  const eps = 0.25
  const hx = (height(x + eps, z) - height(x - eps, z)) / (2 * eps)
  const hz = (height(x, z + eps) - height(x, z - eps)) / (2 * eps)
  const inv = 1 / Math.hypot(hx, 1, hz)
  out.y = y
  out.nx = -hx * inv
  out.ny = inv
  out.nz = -hz * inv
}

const BUFFELS_RIVER_LINE: readonly [number, number][] = [
  [1128, -1022],
  [1029, -921],
  [882, -802],
  [784, -749],
  [666, -715],
  [547, -745],
  [469, -838],
  [310, -895],
  [193, -922],
  [20, -985],
  [-138, -1037],
]

function distToRiver(x: number, z: number) {
  let best = Infinity
  for (let i = 1; i < BUFFELS_RIVER_LINE.length; i++) {
    const [ax, az] = BUFFELS_RIVER_LINE[i - 1]
    const [bx, bz] = BUFFELS_RIVER_LINE[i]
    const dx = bx - ax,
      dz = bz - az
    const len2 = dx * dx + dz * dz
    let t = ((x - ax) * dx + (z - az) * dz) / len2
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const d2 = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2
    if (d2 < best) best = d2
  }
  return Math.sqrt(best)
}

// ---------------------------------------------------------------------------
// Procedural matte PBR texture generators (no external assets)
// ---------------------------------------------------------------------------
function createFurTextures() {
  const size = 128
  const colCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colCanvas.width = colCanvas.height = bumpCanvas.width = bumpCanvas.height = size
  const cCtx = colCanvas.getContext('2d')!
  const bCtx = bumpCanvas.getContext('2d')!

  // Matte grizzled dark olive-brown to warm umber Cape chacma fur (tuned for ACES tone mapping)
  cCtx.fillStyle = '#5a503d'
  cCtx.fillRect(0, 0, size, size)
  bCtx.fillStyle = '#787878'
  bCtx.fillRect(0, 0, size, size)

  const rand = mulberry32(4109)
  // Soft mottled undercoat patches
  for (let i = 0; i < 200; i++) {
    const x = rand() * size,
      y = rand() * size,
      r = 4 + rand() * 14
    const v = rand()
    cCtx.fillStyle =
      v < 0.35 ? 'rgba(54, 47, 35, 0.32)' : v < 0.72 ? 'rgba(104, 92, 68, 0.28)' : 'rgba(132, 117, 86, 0.22)'
    cCtx.beginPath()
    cCtx.arc(x, y, r, 0, Math.PI * 2)
    cCtx.fill()
  }
  // Fine directional ticked hair strokes
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size,
      y = rand() * size
    const len = 3 + rand() * 7
    const dx = (rand() - 0.5) * 1.4
    const tone = rand()
    cCtx.strokeStyle =
      tone < 0.3 ? 'rgba(40, 34, 25, 0.52)' : tone < 0.72 ? 'rgba(96, 85, 62, 0.5)' : 'rgba(146, 130, 96, 0.42)'
    cCtx.lineWidth = 0.8 + rand() * 0.7
    cCtx.beginPath()
    cCtx.moveTo(x, y)
    cCtx.lineTo(x + dx, y + len)
    cCtx.stroke()

    const g = Math.floor(82 + tone * 120)
    bCtx.strokeStyle = `rgb(${g},${g},${g})`
    bCtx.lineWidth = 0.9
    bCtx.beginPath()
    bCtx.moveTo(x, y)
    bCtx.lineTo(x + dx, y + len)
    bCtx.stroke()
  }

  const map = new T.CanvasTexture(colCanvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.colorSpace = T.SRGBColorSpace
  map.repeat.set(2, 2)

  const bumpMap = new T.CanvasTexture(bumpCanvas)
  bumpMap.wrapS = bumpMap.wrapT = T.RepeatWrapping
  bumpMap.repeat.set(2, 2)
  return { map, bumpMap }
}

// Procedural scute-plate carapace texture + bump map for Cape tortoises
function createShellTextures(species: 'angulate' | 'padloper') {
  const size = 256
  const colCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colCanvas.width = colCanvas.height = bumpCanvas.width = bumpCanvas.height = size
  const cCtx = colCanvas.getContext('2d')!
  const bCtx = bumpCanvas.getContext('2d')!

  // Base dark scute seam & marginal skirt
  cCtx.fillStyle = species === 'angulate' ? '#251e16' : '#2a271b'
  cCtx.fillRect(0, 0, size, size)
  bCtx.fillStyle = '#383838'
  bCtx.fillRect(0, 0, size, size)

  // Draw anatomical scute rows (vertebral dome -> costal flanks -> marginal rim)
  // Upper hemisphere sphere UV: v=0.5..1.0 maps equator -> pole (canvas y=size..0)
  const drawScute = (cx: number, cy: number, rx: number, ry: number, light: string, mid: string, edge: string) => {
    // Raised scute dome on bump map
    const bg = bCtx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry))
    bg.addColorStop(0, '#dedede')
    bg.addColorStop(0.68, '#b4b4b4')
    bg.addColorStop(0.92, '#626262')
    bg.addColorStop(1, '#262626')
    bCtx.fillStyle = bg
    bCtx.beginPath()
    bCtx.ellipse(cx, cy, rx * 0.94, ry * 0.94, 0, 0, Math.PI * 2)
    bCtx.fill()

    // Colored scute plate with horn-ochre/olive center and dark border
    const cg = cCtx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.08, cx, cy, Math.max(rx, ry))
    cg.addColorStop(0, light)
    cg.addColorStop(0.42, mid)
    cg.addColorStop(0.8, edge)
    cg.addColorStop(1, '#1d1711')
    cCtx.fillStyle = cg
    cCtx.beginPath()
    cCtx.ellipse(cx, cy, rx * 0.93, ry * 0.93, 0, 0, Math.PI * 2)
    cCtx.fill()

    // Fine concentric growth rings on each scute
    cCtx.strokeStyle = 'rgba(22, 17, 12, 0.34)'
    cCtx.lineWidth = 1.1
    bCtx.strokeStyle = 'rgba(65, 65, 65, 0.5)'
    bCtx.lineWidth = 0.9
    for (const s of [0.38, 0.58, 0.76]) {
      cCtx.beginPath()
      cCtx.ellipse(cx, cy, rx * s, ry * s, 0, 0, Math.PI * 2)
      cCtx.stroke()
      bCtx.beginPath()
      bCtx.ellipse(cx, cy, rx * s, ry * s, 0, 0, Math.PI * 2)
      bCtx.stroke()
    }
  }

  const light = species === 'angulate' ? '#bfa05f' : '#968e5c'
  const mid = species === 'angulate' ? '#8c703c' : '#6c6640'
  const edge = species === 'angulate' ? '#3a2d1d' : '#353121'

  // Top dome vertebral scutes (near canvas top y ~ 18..58)
  for (let i = 0; i < 6; i++) {
    const cx = ((i + 0.5) / 6) * size
    drawScute(cx, 30, 24, 22, light, mid, edge)
  }
  // Mid costal scutes (y ~ 72..120)
  for (let i = 0; i < 8; i++) {
    const cx = ((i + 0.5) / 8) * size
    drawScute(cx, 84, 19, 26, light, mid, edge)
  }
  // Lower costal / supra-marginal band (y ~ 134..180)
  for (let i = 0; i < 10; i++) {
    const cx = ((i + 0.25) / 10) * size
    drawScute(cx, 142, 15, 22, mid, edge, '#231b13')
  }
  // Marginal rim scutes with angulate triangular horn chevrons near equator (y ~ 190..252)
  for (let i = 0; i < 16; i++) {
    const cx = ((i + 0.5) / 16) * size
    drawScute(cx, 204, 10, 18, species === 'angulate' ? '#957745' : '#6c6540', '#3a2d1e', '#1c150f')
  }

  // Subtle organic wear / dust grain
  const rand = mulberry32(species === 'angulate' ? 9123 : 7411)
  for (let i = 0; i < 600; i++) {
    const x = rand() * size,
      y = rand() * size
    cCtx.fillStyle = rand() < 0.5 ? 'rgba(20, 16, 11, 0.14)' : 'rgba(170, 150, 112, 0.1)'
    cCtx.fillRect(x, y, 1.5, 1.5)
  }

  const map = new T.CanvasTexture(colCanvas)
  map.wrapS = T.RepeatWrapping
  map.wrapT = T.ClampToEdgeWrapping
  map.colorSpace = T.SRGBColorSpace

  const bumpMap = new T.CanvasTexture(bumpCanvas)
  bumpMap.wrapS = T.RepeatWrapping
  bumpMap.wrapT = T.ClampToEdgeWrapping
  return { map, bumpMap }
}

function createWildlifeMaterials() {
  const fur = createFurTextures()
  const angulateShell = createShellTextures('angulate')
  const padloperShell = createShellTextures('padloper')

  const baboonCoat = new T.MeshStandardMaterial({
    color: 0xffffff,
    map: fur.map,
    bumpMap: fur.bumpMap,
    bumpScale: 0.026,
    roughness: 0.92,
    metalness: 0,
  })
  const baboonMantle = new T.MeshStandardMaterial({
    color: 0xd6cebe,
    map: fur.map,
    bumpMap: fur.bumpMap,
    bumpScale: 0.032,
    roughness: 0.95,
    metalness: 0,
  })
  const baboonDark = new T.MeshStandardMaterial({
    color: 0x332d25,
    bumpMap: fur.bumpMap,
    bumpScale: 0.015,
    roughness: 0.89,
    metalness: 0,
  })
  const baboonEye = new T.MeshStandardMaterial({
    color: 0x120d08,
    roughness: 0.16,
    metalness: 0.05,
  })

  const angulateCarapace = new T.MeshStandardMaterial({
    color: 0xffffff,
    map: angulateShell.map,
    bumpMap: angulateShell.bumpMap,
    bumpScale: 0.022,
    roughness: 0.77,
    metalness: 0,
  })
  const angulatePlastron = new T.MeshStandardMaterial({
    color: 0x7a4b32, // Subtle warm reddish-amber angulate underside rim
    bumpMap: angulateShell.bumpMap,
    bumpScale: 0.008,
    roughness: 0.84,
    metalness: 0,
  })
  const padloperCarapace = new T.MeshStandardMaterial({
    color: 0xffffff,
    map: padloperShell.map,
    bumpMap: padloperShell.bumpMap,
    bumpScale: 0.02,
    roughness: 0.79,
    metalness: 0,
  })
  const padloperPlastron = new T.MeshStandardMaterial({
    color: 0x6f6443,
    roughness: 0.84,
    metalness: 0,
  })
  const tortoiseSkin = new T.MeshStandardMaterial({
    color: 0x4f4737,
    bumpMap: fur.bumpMap,
    bumpScale: 0.014,
    roughness: 0.89,
    metalness: 0,
  })

  const disposables: (T.Material | T.Texture)[] = [
    fur.map,
    fur.bumpMap,
    angulateShell.map,
    angulateShell.bumpMap,
    padloperShell.map,
    padloperShell.bumpMap,
    baboonCoat,
    baboonMantle,
    baboonDark,
    baboonEye,
    angulateCarapace,
    angulatePlastron,
    padloperCarapace,
    padloperPlastron,
    tortoiseSkin,
  ]

  return {
    baboonCoat,
    baboonMantle,
    baboonDark,
    baboonEye,
    angulateCarapace,
    angulatePlastron,
    padloperCarapace,
    padloperPlastron,
    tortoiseSkin,
    dispose: () => {
      for (const item of disposables) item.dispose()
    },
  }
}

type WildlifeMaterials = ReturnType<typeof createWildlifeMaterials>

// ---------------------------------------------------------------------------
// Articulated Chacma Baboon Rig (realistic proportions, exact paw contact)
// ---------------------------------------------------------------------------
type BaboonRig = {
  root: T.Group
  bodyPivot: T.Group
  headPivot: T.Group
  tail1: T.Group
  tail2: T.Group
  tail3: T.Group
  armL: T.Group
  armR: T.Group
  foreL: T.Group
  foreR: T.Group
  legL: T.Group
  legR: T.Group
  shinL: T.Group
  shinR: T.Group
  scale: number
  animUniform?: { value: T.Vector4 }
  disposeMat?: () => void
}

// Smooth continuous anatomical chacma baboon torso (no pinched sphere seams).
// Longitudinal axis runs from rump (z = -0.37) to chest/neck base (z = +0.34).
function buildBaboonTorsoGeo(isMale: boolean): T.BufferGeometry {
  // [z, halfWidth, topY, bottomY]
  const profile: readonly [number, number, number, number][] = isMale
    ? [
        [-0.37, 0.032, 0.04, -0.025],
        [-0.33, 0.088, 0.095, -0.07],
        [-0.26, 0.128, 0.122, -0.102],
        [-0.17, 0.124, 0.126, -0.092],
        [-0.06, 0.114, 0.132, -0.072],
        [0.05, 0.136, 0.168, -0.095],
        [0.16, 0.168, 0.215, -0.122],
        [0.25, 0.156, 0.218, -0.105],
        [0.31, 0.112, 0.188, -0.048],
        [0.355, 0.055, 0.148, 0.035],
      ]
    : [
        [-0.36, 0.03, 0.038, -0.022],
        [-0.32, 0.082, 0.092, -0.068],
        [-0.25, 0.122, 0.118, -0.096],
        [-0.16, 0.116, 0.12, -0.084],
        [-0.05, 0.106, 0.125, -0.065],
        [0.06, 0.124, 0.152, -0.086],
        [0.16, 0.144, 0.185, -0.108],
        [0.24, 0.132, 0.188, -0.092],
        [0.30, 0.096, 0.162, -0.042],
        [0.345, 0.048, 0.132, 0.028],
      ]

  const radial = 16
  const rings = profile.length
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let r = 0; r < rings; r++) {
    const [z, rx, topY, botY] = profile[r]
    const cy = (topY + botY) * 0.5
    const ry = (topY - botY) * 0.5
    const v = r / (rings - 1)
    for (let s = 0; s <= radial; s++) {
      const u = s / radial
      const a = u * Math.PI * 2
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      // Slightly broader dorsal back & tapered ventral keel for authentic primate ribcage
      const widthMod = sa > 0 ? 1 + 0.06 * sa : 1 - 0.14 * -sa
      const x = ca * rx * widthMod
      const y = cy + sa * ry
      positions.push(x, y, z)
      uvs.push(u * 1.4, v * 1.8)
    }
  }

  const stride = radial + 1
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < radial; s++) {
      const a = r * stride + s
      const b = a + 1
      const c = (r + 1) * stride + s
      const d = c + 1
      // Outward-facing CCW winding: (b - a) × (c - a) = (+cos a, +sin a, 0)
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  // Close rear (-Z) and front (+Z) caps with outward normals
  const rearCenterIdx = positions.length / 3
  positions.push(0, (profile[0][2] + profile[0][3]) * 0.5, profile[0][0] - 0.015)
  uvs.push(0.5, 0)
  for (let s = 0; s < radial; s++) indices.push(rearCenterIdx, s + 1, s)

  const frontCenterIdx = positions.length / 3
  const last = profile[rings - 1]
  positions.push(0, (last[2] + last[3]) * 0.5, last[0] + 0.015)
  uvs.push(0.5, 1)
  const base = (rings - 1) * stride
  for (let s = 0; s < radial; s++) indices.push(frontCenterIdx, base + s, base + s + 1)

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Smoothly tapered elongated dog-like chacma baboon snout (wide at cheek bridge -> rounded dark tip)
function buildBaboonSnoutGeo(): T.BufferGeometry {
  // [z, rx, topY, botY]
  const profile: readonly [number, number, number, number][] = [
    [0.055, 0.056, 0.048, -0.036],
    [0.105, 0.047, 0.038, -0.034],
    [0.155, 0.037, 0.026, -0.03],
    [0.205, 0.029, 0.014, -0.024],
    [0.236, 0.019, 0.004, -0.018],
  ]
  const radial = 12
  const rings = profile.length
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let r = 0; r < rings; r++) {
    const [z, rx, topY, botY] = profile[r]
    const cy = (topY + botY) * 0.5
    const ry = (topY - botY) * 0.5
    const v = r / (rings - 1)
    for (let s = 0; s <= radial; s++) {
      const u = s / radial
      const a = u * Math.PI * 2
      const x = Math.cos(a) * rx
      const y = cy + Math.sin(a) * ry
      positions.push(x, y, z)
      uvs.push(u, v)
    }
  }
  const stride = radial + 1
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < radial; s++) {
      const a = r * stride + s
      const b = a + 1
      const c = (r + 1) * stride + s
      const d = c + 1
      // Outward-facing CCW winding
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }
  const tipIdx = positions.length / 3
  const last = profile[rings - 1]
  positions.push(0, (last[2] + last[3]) * 0.5 - 0.002, last[0] + 0.01)
  uvs.push(0.5, 1)
  const base = (rings - 1) * stride
  for (let s = 0; s < radial; s++) indices.push(tipIdx, base + s, base + s + 1)

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function buildTortoiseDomeGeo(species: 'angulate' | 'padloper'): T.BufferGeometry {
  const W = species === 'angulate' ? 0.68 : 0.78
  const H = species === 'angulate' ? 0.46 : 0.38
  // Unit-length (L = 1.0) sculpted carapace dome with subtle vertebral & costal scute bossing
  const domeGeo = new T.SphereGeometry(0.5, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.54)
  const pos = domeGeo.attributes.position as T.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    const rim = Math.max(0, 1 - y * 3.4)
    const flare = 1 + rim * 0.09
    const scuteRelief = 1 + 0.035 * Math.sin(z * 26) * Math.cos(x * 16) * (1 - rim)
    x *= W * flare
    z *= flare
    y = Math.max(0, y) * H * 1.96 * scuteRelief
    pos.setXYZ(i, x, y, z)
  }
  domeGeo.computeVertexNormals()
  return domeGeo
}

function createWildlifeGeometries() {
  const sphere = new T.SphereGeometry(1, 14, 10)
  const capsule = new T.CapsuleGeometry(0.5, 1, 5, 10)
  const upperLimbGeo = new T.CylinderGeometry(0.56, 0.38, 1, 10)
  const lowerLimbGeo = new T.CylinderGeometry(0.42, 0.31, 1, 10)
  const pawBox = new T.SphereGeometry(1, 8, 6)
  const maleTorsoGeo = buildBaboonTorsoGeo(true)
  const femaleTorsoGeo = buildBaboonTorsoGeo(false)
  const snoutGeo = buildBaboonSnoutGeo()
  const angulateDomeGeo = buildTortoiseDomeGeo('angulate')
  const padloperDomeGeo = buildTortoiseDomeGeo('padloper')
  const plastronGeo = new T.CylinderGeometry(0.45, 0.41, 0.06, 14)
  const unitSphere = new T.SphereGeometry(1, 10, 7)
  const unitCyl = new T.CylinderGeometry(0.85, 1.0, 1, 8)
  const all: T.BufferGeometry[] = [
    sphere,
    capsule,
    upperLimbGeo,
    lowerLimbGeo,
    pawBox,
    maleTorsoGeo,
    femaleTorsoGeo,
    snoutGeo,
    angulateDomeGeo,
    padloperDomeGeo,
    plastronGeo,
    unitSphere,
    unitCyl,
  ]
  return {
    sphere,
    capsule,
    upperLimbGeo,
    lowerLimbGeo,
    pawBox,
    maleTorsoGeo,
    femaleTorsoGeo,
    snoutGeo,
    angulateDomeGeo,
    padloperDomeGeo,
    plastronGeo,
    unitSphere,
    unitCyl,
    dispose: () => {
      for (const g of all) g.dispose()
    },
  }
}

type WildlifeGeometries = ReturnType<typeof createWildlifeGeometries>

function buildBaboonRig(
  mats: WildlifeMaterials,
  geos: WildlifeGeometries,
  role: 'male' | 'female' | 'juvenile',
  scale: number,
  baboonAsset?: BaboonAsset | null,
): BaboonRig {
  const root = new T.Group()
  root.scale.setScalar(scale)

  // Photorealistic sculpted GLB baboon with seamless GPU vertex-shader walk, head-scan & tail animation
  if (baboonAsset) {
    const animUniform = { value: new T.Vector4(0, 0, 0, 0) }
    const mat = baboonAsset.material.clone()
    // Subtle natural chacma coat tone variation by age/sex (dark charcoal-olive adult male -> lighter juvenile)
    if (role === 'male') {
      mat.color.setHex(0xd2cbc0)
    } else if (role === 'female') {
      mat.color.setHex(0xe4ddd0)
    } else {
      mat.color.setHex(0xf0e9dc)
    }
    mat.customProgramCacheKey = () => 'baboon-organic-v1'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uBabAnim = animUniform
      shader.vertexShader =
        'uniform vec4 uBabAnim;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          {
            float gait = uBabAnim.x;
            float walk = uBabAnim.y;
            float headYaw = uBabAnim.z;
            float rest = uBabAnim.w;

            // Smooth seamless quadruped diagonal stride (front-left & back-right vs front-right & back-left)
            float legZone = smoothstep(0.35, 0.05, transformed.y);
            float isFront = smoothstep(-0.04, 0.08, transformed.z);
            float isLeft = smoothstep(-0.02, 0.02, transformed.x);
            float phase = gait + 3.14159265 * abs(isFront - isLeft);
            float swing = sin(phase) * walk * legZone;
            float lift = max(0.0, cos(phase)) * walk * legZone;
            transformed.z += swing * 0.095;
            transformed.y += lift * 0.036;

            // Gentle head scanning & foraging tilt around neck pivot (0.0, 0.47, 0.16)
            float headZone = smoothstep(0.14, 0.28, transformed.z) * smoothstep(0.28, 0.46, transformed.y);
            if (headZone > 0.001) {
              vec3 p = transformed - vec3(0.0, 0.47, 0.16);
              float cy = cos(headYaw * headZone), sy = sin(headYaw * headZone);
              float rx = p.x * cy + p.z * sy;
              float rz = -p.x * sy + p.z * cy;
              float dip = rest * 0.14 * headZone;
              float cx = cos(dip), sx = sin(dip);
              float ry = p.y * cx - rz * sx;
              rz = p.y * sx + rz * cx;
              transformed = vec3(rx, ry, rz) + vec3(0.0, 0.47, 0.16);
            }

            // Gentle arched tail sway (z < -0.18, y > 0.24)
            float tailZone = smoothstep(-0.18, -0.34, transformed.z) * smoothstep(0.24, 0.42, transformed.y);
            transformed.x += sin(gait * 0.65 + headYaw * 2.2) * 0.038 * tailZone;

            // Subtle relaxed resting posture settle & breathing without detaching paws from y = 0
            float bodyZone = smoothstep(0.08, 0.34, transformed.y);
            transformed.y -= rest * 0.042 * bodyZone * smoothstep(0.22, -0.24, transformed.z);
            transformed.y += abs(sin(gait)) * 0.012 * walk * bodyZone;
          }`,
        )
    }

    const mesh = new T.Mesh(baboonAsset.geometry, mat)
    if (role === 'male') {
      mesh.scale.set(1.07, 1.02, 1.03)
    } else if (role === 'juvenile') {
      mesh.scale.set(0.96, 1.0, 0.94)
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)

    const dummy = new T.Group()
    return {
      root,
      bodyPivot: dummy,
      headPivot: dummy,
      tail1: dummy,
      tail2: dummy,
      tail3: dummy,
      armL: dummy,
      armR: dummy,
      foreL: dummy,
      foreR: dummy,
      legL: dummy,
      legR: dummy,
      shinL: dummy,
      shinR: dummy,
      scale,
      animUniform,
      disposeMat: () => mat.dispose(),
    }
  }

  const cast = (m: T.Mesh) => {
    m.castShadow = true
    m.receiveShadow = true
    return m
  }

  const { sphere, capsule, upperLimbGeo, lowerLimbGeo, pawBox, snoutGeo } = geos
  const torsoGeo = role === 'male' ? geos.maleTorsoGeo : geos.femaleTorsoGeo

  // Local coordinate convention at scale=1.0:
  // Ground contact = y = 0.00. Shoulder height ~ 0.66 m, body length ~ 1.04 m.
  const bodyPivot = new T.Group()
  bodyPivot.position.set(0, 0.46, 0)
  root.add(bodyPivot)

  const coat = mats.baboonCoat
  const mantle = role === 'male' ? mats.baboonMantle : mats.baboonCoat

  // Continuous sculpted anatomical torso (heavy sloping shoulders -> tucked waist -> muscular haunches)
  const torso = cast(new T.Mesh(torsoGeo, role === 'male' ? mats.baboonMantle : coat))
  bodyPivot.add(torso)

  // --- Articulated Neck & Tapered Dog-like Chacma Head ---
  const headPivot = new T.Group()
  headPivot.position.set(0, 0.135, 0.34)
  bodyPivot.add(headPivot)

  const neck = cast(new T.Mesh(capsule, mantle))
  neck.scale.set(0.145, 0.09, 0.155)
  neck.position.set(0, -0.022, -0.02)
  neck.rotation.x = 0.85
  headPivot.add(neck)

  const headScale = role === 'juvenile' ? 1.12 : role === 'male' ? 1.04 : 0.96
  const headGroup = new T.Group()
  headGroup.scale.setScalar(headScale)
  headPivot.add(headGroup)

  const cranium = cast(new T.Mesh(sphere, mantle))
  cranium.scale.set(0.088, 0.082, 0.104)
  cranium.position.set(0, 0.036, 0.028)
  headGroup.add(cranium)

  // Prominent supraorbital brow ridge
  const brow = cast(new T.Mesh(sphere, mats.baboonDark))
  brow.scale.set(0.072, 0.024, 0.044)
  brow.position.set(0, 0.052, 0.102)
  headGroup.add(brow)

  for (const s of [-1, 1]) {
    const cheek = cast(new T.Mesh(sphere, mantle))
    cheek.scale.set(0.05, 0.058, 0.068)
    cheek.position.set(s * 0.064, 0.005, 0.045)
    headGroup.add(cheek)

    const ear = cast(new T.Mesh(sphere, mats.baboonDark))
    ear.scale.set(0.016, 0.03, 0.025)
    ear.position.set(s * 0.082, 0.045, 0.004)
    headGroup.add(ear)

    const eye = new T.Mesh(sphere, mats.baboonEye)
    eye.scale.setScalar(0.012)
    eye.position.set(s * 0.03, 0.033, 0.114)
    headGroup.add(eye)
  }

  // Smoothly tapered dark dog-like chacma muzzle
  const snout = cast(new T.Mesh(snoutGeo, mats.baboonDark))
  headGroup.add(snout)

  // --- Characteristic Kinked/Drooping 3-Segment Chacma Tail ---
  // Note: rotating -Z by +X tilts UP; rotating by -X tilts DOWN!
  const tail1 = new T.Group()
  tail1.position.set(0, 0.045, -0.355)
  tail1.rotation.x = 0.54 // Arches gently upward & back from rump
  bodyPivot.add(tail1)

  const t1Mesh = cast(new T.Mesh(capsule, coat))
  t1Mesh.scale.set(0.046, 0.125, 0.046)
  t1Mesh.rotation.x = -Math.PI * 0.5
  t1Mesh.position.set(0, 0, -0.085)
  tail1.add(t1Mesh)

  const tail2 = new T.Group()
  tail2.position.set(0, 0, -0.165)
  tail2.rotation.x = -1.72 // Characteristic sharp downward chacma kink
  tail1.add(tail2)

  const t2Mesh = cast(new T.Mesh(capsule, coat))
  t2Mesh.scale.set(0.038, 0.165, 0.038)
  t2Mesh.rotation.x = -Math.PI * 0.5
  t2Mesh.position.set(0, 0, -0.105)
  tail2.add(t2Mesh)

  const tail3 = new T.Group()
  tail3.position.set(0, 0, -0.21)
  tail3.rotation.x = -0.2 // Soft drooping dark tail tip
  tail2.add(tail3)

  const t3Mesh = cast(new T.Mesh(capsule, mats.baboonDark))
  t3Mesh.scale.set(0.031, 0.115, 0.031)
  t3Mesh.rotation.x = -Math.PI * 0.5
  t3Mesh.position.set(0, 0, -0.08)
  tail3.add(t3Mesh)

  // --- Organic Articulated Front Limbs (Shoulder pivot at y = 0.51 -> paw sole at y = 0.00) ---
  function makeArm(side: number) {
    const upper = new T.Group()
    upper.position.set(side * 0.112, 0.51, 0.22)
    root.add(upper)

    // Deltoid shoulder blend into ribcage
    const shoulderCap = cast(new T.Mesh(sphere, mantle))
    shoulderCap.scale.set(0.056, 0.068, 0.068)
    shoulderCap.position.set(side * -0.01, -0.008, -0.004)
    upper.add(shoulderCap)

    const uLen = 0.255
    const uMesh = cast(new T.Mesh(upperLimbGeo, mantle))
    uMesh.scale.set(0.102, uLen, 0.112)
    uMesh.position.set(0, -uLen * 0.5, 0)
    upper.add(uMesh)

    const elbowCap = cast(new T.Mesh(sphere, coat))
    elbowCap.scale.set(0.04, 0.042, 0.044)
    elbowCap.position.set(0, -uLen, 0)
    upper.add(elbowCap)

    const fore = new T.Group()
    fore.position.set(0, -uLen, 0)
    upper.add(fore)

    const fLen = 0.24
    const fMesh = cast(new T.Mesh(lowerLimbGeo, coat))
    fMesh.scale.set(0.092, fLen, 0.098)
    fMesh.position.set(0, -fLen * 0.5, 0)
    fore.add(fMesh)

    // Dark wrist & splayed hand resting squarely at y = 0.00
    const hand = cast(new T.Mesh(pawBox, mats.baboonDark))
    hand.scale.set(0.036, 0.02, 0.064)
    hand.position.set(0, -fLen - 0.004, 0.022)
    fore.add(hand)

    return { upper, fore }
  }

  // --- Organic Articulated Hind Limbs (Hip pivot at y = 0.44 -> foot sole at y = 0.00) ---
  function makeLeg(side: number) {
    const upper = new T.Group()
    upper.position.set(side * 0.108, 0.44, -0.225)
    root.add(upper)

    const hipCap = cast(new T.Mesh(sphere, coat))
    hipCap.scale.set(0.06, 0.074, 0.084)
    hipCap.position.set(side * -0.012, -0.008, 0.01)
    upper.add(hipCap)

    const uLen = 0.225
    const uMesh = cast(new T.Mesh(upperLimbGeo, coat))
    uMesh.scale.set(0.115, uLen, 0.132)
    uMesh.position.set(0, -uLen * 0.5, 0)
    upper.add(uMesh)

    const kneeCap = cast(new T.Mesh(sphere, coat))
    kneeCap.scale.set(0.044, 0.046, 0.05)
    kneeCap.position.set(0, -uLen, 0)
    upper.add(kneeCap)

    const shin = new T.Group()
    shin.position.set(0, -uLen, 0)
    upper.add(shin)

    const sLen = 0.205
    const sMesh = cast(new T.Mesh(lowerLimbGeo, coat))
    sMesh.scale.set(0.092, sLen, 0.102)
    sMesh.position.set(0, -sLen * 0.5, 0)
    shin.add(sMesh)

    const foot = cast(new T.Mesh(pawBox, mats.baboonDark))
    foot.scale.set(0.038, 0.02, 0.072)
    foot.position.set(0, -sLen - 0.002, 0.024)
    shin.add(foot)

    return { upper, shin }
  }

  const aL = makeArm(1)
  const aR = makeArm(-1)
  const lL = makeLeg(1)
  const lR = makeLeg(-1)

  return {
    root,
    bodyPivot,
    headPivot,
    tail1,
    tail2,
    tail3,
    armL: aL.upper,
    armR: aR.upper,
    foreL: aL.fore,
    foreR: aR.fore,
    legL: lL.upper,
    legR: lR.upper,
    shinL: lL.shin,
    shinR: lR.shin,
    scale,
  }
}

// ---------------------------------------------------------------------------
// Articulated Cape Tortoise Rig (Angulate 0.22–0.32 m, Padloper 0.10–0.14 m)
// ---------------------------------------------------------------------------
type TortoiseRig = {
  root: T.Group
  headPivot: T.Group
  legFL: T.Group
  legFR: T.Group
  legBL: T.Group
  legBR: T.Group
  shellLength: number
}

function buildTortoiseRig(
  mats: WildlifeMaterials,
  geos: WildlifeGeometries,
  species: 'angulate' | 'padloper',
  shellLength: number,
): TortoiseRig {
  const root = new T.Group()
  root.scale.setScalar(shellLength)

  const cast = (m: T.Mesh) => {
    m.castShadow = true
    m.receiveShadow = true
    return m
  }

  // Unit-length (L = 1.0) local dimensions scaled cleanly by root.scale = shellLength
  const W = species === 'angulate' ? 0.68 : 0.78
  const H = species === 'angulate' ? 0.46 : 0.38
  const bellyY = 0.095 // Ground clearance under plastron (~2.5 cm on a 26 cm angulate)

  const carapace = cast(
    new T.Mesh(
      species === 'angulate' ? geos.angulateDomeGeo : geos.padloperDomeGeo,
      species === 'angulate' ? mats.angulateCarapace : mats.padloperCarapace,
    ),
  )
  carapace.position.y = bellyY
  root.add(carapace)

  // Plastron underside tucked cleanly inside carapace rim + signature angulate gular projection
  const plastron = cast(
    new T.Mesh(geos.plastronGeo, species === 'angulate' ? mats.angulatePlastron : mats.padloperPlastron),
  )
  plastron.scale.set(W * 0.9, 0.9, 0.88)
  plastron.position.y = bellyY + 0.008
  root.add(plastron)

  if (species === 'angulate') {
    const gular = cast(new T.Mesh(geos.unitSphere, mats.angulatePlastron))
    gular.scale.set(W * 0.12, 0.026, 0.095)
    gular.position.set(0, bellyY + 0.014, 0.455)
    root.add(gular)
  }

  // Head & extendable neck
  const headPivot = new T.Group()
  headPivot.position.set(0, bellyY + H * 0.24, 0.44)
  root.add(headPivot)

  const { unitSphere, unitCyl } = geos

  const neck = cast(new T.Mesh(unitCyl, mats.tortoiseSkin))
  neck.scale.set(0.062, 0.17, 0.062)
  neck.rotation.x = Math.PI * 0.45
  neck.position.set(0, -0.01, 0.04)
  headPivot.add(neck)

  const head = cast(new T.Mesh(unitSphere, mats.tortoiseSkin))
  head.scale.set(0.068, 0.058, 0.095)
  head.position.set(0, 0.01, 0.13)
  headPivot.add(head)

  for (const s of [-1, 1]) {
    const eye = new T.Mesh(unitSphere, mats.baboonEye)
    eye.scale.setScalar(0.013)
    eye.position.set(s * 0.052, 0.025, 0.165)
    headPivot.add(eye)
  }

  // Tiny rear tail
  const tail = cast(new T.Mesh(unitCyl, mats.tortoiseSkin))
  tail.scale.set(0.03, 0.085, 0.03)
  tail.rotation.x = -1.1
  tail.position.set(0, bellyY + 0.025, -0.49)
  root.add(tail)

  // Four sturdy scaly legs resting squarely at y = 0.00
  function makeFoot(sx: number, sz: number) {
    const leg = new T.Group()
    const hipY = bellyY + 0.065
    leg.position.set(sx * W * 0.34, hipY, sz * 0.28)
    root.add(leg)

    const legLen = hipY - 0.01
    const shaft = cast(new T.Mesh(unitCyl, mats.tortoiseSkin))
    shaft.scale.set(0.062, legLen, 0.068)
    shaft.position.set(sx * 0.02, -legLen * 0.5, 0)
    shaft.rotation.z = sx * -0.14
    leg.add(shaft)

    const pad = cast(new T.Mesh(unitSphere, mats.tortoiseSkin))
    pad.scale.set(0.068, 0.028, 0.076)
    pad.position.set(sx * 0.03, -hipY + 0.016, 0.01)
    leg.add(pad)

    return leg
  }

  const legFL = makeFoot(1, 1)
  const legFR = makeFoot(-1, 1)
  const legBL = makeFoot(1, -1)
  const legBR = makeFoot(-1, -1)

  return { root, headPivot, legFL, legFR, legBL, legBR, shellLength }
}

// ---------------------------------------------------------------------------
// Agent runtime state types
// ---------------------------------------------------------------------------
type RoofHome = {
  id: number
  collider: BuildingCollider
  tris: RoofTri[]
  cx: number
  cz: number
}

type BaboonAgent = {
  troopId: number
  rig: BaboonRig
  role: 'male' | 'female' | 'juvenile'
  mode: BaboonMode
  home: RoofHome | null
  anchorX: number
  anchorZ: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  yaw: number
  state: 'walk' | 'rest'
  stateTimer: number
  walkSpeed: number
  gaitPhase: number
  sitBlend: number
  targetX: number
  targetZ: number
  headPhase: number
  foragePhase: number
  quat: T.Quaternion
}

type TortoiseAgent = {
  rig: TortoiseRig
  species: 'angulate' | 'padloper'
  homeX: number
  homeZ: number
  radius: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  yaw: number
  state: 'crawl' | 'pause'
  stateTimer: number
  crawlSpeed: number
  gaitPhase: number
  headPhase: number
  headExtend: number
  turnRate: number
  quat: T.Quaternion
}

// ---------------------------------------------------------------------------
// Main Wildlife Spawner & Update Loop
// ---------------------------------------------------------------------------
export function createPringleBayWildlife({
  scene,
  terrainMesh,
  colliders,
  roads,
  boundary,
  riverBank,
  baboonAsset = null,
}: WildlifeOptions): WildlifeSystem {
  const { seed, forcedMode } = resolveSeed()
  const rng = mulberry32(seed)
  const mats = createWildlifeMaterials()
  const geos = createWildlifeGeometries()
  const group = new T.Group()
  group.name = 'Pringle Bay wildlife'
  scene.add(group)

  // Spatial helper: distance to nearest road (both paved lanes & any road)
  const ROAD_CELL = 40
  const roadKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768)
  const roadGrid = new Map<number, RoadSegment[]>()
  for (const r of roads) {
    const pad = r.half + 14
    const x0 = Math.floor((Math.min(r.a.x, r.b.x) - pad) / ROAD_CELL)
    const x1 = Math.floor((Math.max(r.a.x, r.b.x) + pad) / ROAD_CELL)
    const z0 = Math.floor((Math.min(r.a.y, r.b.y) - pad) / ROAD_CELL)
    const z1 = Math.floor((Math.max(r.a.y, r.b.y) + pad) / ROAD_CELL)
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = roadKey(cx, cz)
        let list = roadGrid.get(k)
        if (!list) roadGrid.set(k, (list = []))
        list.push(r)
      }
    }
  }

  function roadClearance(x: number, z: number): { minEdge: number; onPaved: boolean; onAnyRoad: boolean } {
    const bucket = roadGrid.get(roadKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL)))
    if (!bucket) return { minEdge: Infinity, onPaved: false, onAnyRoad: false }
    let minEdge = Infinity
    let onPaved = false
    let onAnyRoad = false
    for (let i = 0; i < bucket.length; i++) {
      const r = bucket[i]
      const dx = r.b.x - r.a.x,
        dz = r.b.y - r.a.y
      const len2 = dx * dx + dz * dz
      if (len2 < 1e-6) continue
      let t = ((x - r.a.x) * dx + (z - r.a.y) * dz) / len2
      if (t < 0) t = 0
      else if (t > 1) t = 1
      const d = Math.hypot(r.a.x + dx * t - x, r.a.y + dz * t - z)
      const edge = d - r.half
      if (edge < minEdge) minEdge = edge
      if (r.main && d <= r.half + 0.75) onPaved = true
      if (d <= r.half + 0.55) onAnyRoad = true
    }
    return { minEdge, onPaved, onAnyRoad }
  }

  // Spatial helper: building footprint avoidance for tortoises & mountain baboons
  const BLDG_CELL = 30
  const bldgGrid = new Map<number, BuildingCollider[]>()
  for (const c of colliders) {
    const pad = 4
    const x0 = Math.floor((c.minX - pad) / BLDG_CELL)
    const x1 = Math.floor((c.maxX + pad) / BLDG_CELL)
    const z0 = Math.floor((c.minZ - pad) / BLDG_CELL)
    const z1 = Math.floor((c.maxZ + pad) / BLDG_CELL)
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = roadKey(cx, cz)
        let list = bldgGrid.get(k)
        if (!list) bldgGrid.set(k, (list = []))
        list.push(c)
      }
    }
  }

  function isNearBuilding(x: number, z: number, margin: number) {
    const bucket = bldgGrid.get(roadKey(Math.floor(x / BLDG_CELL), Math.floor(z / BLDG_CELL)))
    if (!bucket) return false
    for (let i = 0; i < bucket.length; i++) {
      const b = bucket[i]
      if (x < b.minX - margin || x > b.maxX + margin || z < b.minZ - margin || z > b.maxZ + margin) continue
      if (pointInRing(x, z, b.ring) || minEdgeDistance(x, z, b.ring) < margin) return true
    }
    return false
  }

  // Spatial helper: static shrub/bush clearance so tortoises spawn on open verges & clearings
  const SHRUB_CELL = 16
  const shrubGrid = new Map<number, number[]>()
  {
    const m4 = new T.Matrix4()
    const v3 = new T.Vector3()
    scene.traverse((obj) => {
      if (!(obj instanceof T.InstancedMesh)) return
      const mat = obj.material as T.Material | undefined
      if (!mat || !('alphaTest' in mat) || (mat as T.MeshStandardMaterial).alphaTest <= 0) return
      if (obj.count <= 0) return
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, m4)
        v3.setFromMatrixPosition(m4)
        if (v3.x < -1520 || v3.x > 1520 || v3.z < -1220 || v3.z > 1020) continue
        const k = roadKey(Math.floor(v3.x / SHRUB_CELL), Math.floor(v3.z / SHRUB_CELL))
        let list = shrubGrid.get(k)
        if (!list) shrubGrid.set(k, (list = []))
        list.push(v3.x, v3.z)
      }
    })
  }

  function isNearShrub(x: number, z: number, margin: number) {
    const m2 = margin * margin
    const cx0 = Math.floor(x / SHRUB_CELL)
    const cz0 = Math.floor(z / SHRUB_CELL)
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = shrubGrid.get(roadKey(cx0 + dx, cz0 + dz))
        if (!list) continue
        for (let i = 0; i < list.length; i += 2) {
          const sx = list[i] - x
          const sz = list[i + 1] - z
          if (sx * sx + sz * sz < m2) return true
        }
      }
    }
    return false
  }

  // Locate actual rendered roof meshes in scene
  const roofMeshes: T.Mesh[] = []
  for (const obj of scene.children) {
    if (obj instanceof T.Mesh && (obj.name === 'OSM roof' || obj.name === 'OSM tiles' || obj.name === 'OSM solar')) {
      roofMeshes.push(obj)
    }
  }

  // Downward Three.js Raycaster for one-time spawn verification against the actual displaced terrain mesh
  const raycaster = new T.Raycaster()
  const rayOrigin = new T.Vector3()
  const rayDown = new T.Vector3(0, -1, 0)
  const hitScratch: SurfaceHit = { y: 0, nx: 0, ny: 1, nz: 0 }

  function raycastTerrainAtSpawn(x: number, z: number, out: SurfaceHit): boolean {
    sampleTerrainSurface(x, z, out)
    if (!terrainMesh) return true
    rayOrigin.set(x, out.y + 80, z)
    raycaster.set(rayOrigin, rayDown)
    const hits = raycaster.intersectObject(terrainMesh, false)
    if (!hits.length) return false
    const hit = hits[0]
    out.y = hit.point.y
    if (hit.face) {
      out.nx = hit.face.normal.x
      out.ny = hit.face.normal.y
      out.nz = hit.face.normal.z
      if (out.ny < 0) {
        out.nx = -out.nx
        out.ny = -out.ny
        out.nz = -out.nz
      }
    }
    return true
  }

  // Reusable orientation math (zero allocations in update loop)
  const upVec = new T.Vector3(0, 1, 0)
  const surfNormal = new T.Vector3()
  const forwardVec = new T.Vector3()
  const rightVec = new T.Vector3()
  const rotMat = new T.Matrix4()
  const targetQuat = new T.Quaternion()

  function computeSurfaceQuat(nx: number, ny: number, nz: number, yaw: number, out: T.Quaternion) {
    surfNormal.set(nx, ny, nz).normalize()
    // Desired horizontal forward direction (local +Z)
    forwardVec.set(Math.sin(yaw), 0, Math.cos(yaw))
    // Project forward onto surface tangent plane
    forwardVec.addScaledVector(surfNormal, -forwardVec.dot(surfNormal))
    if (forwardVec.lengthSq() < 1e-6) forwardVec.set(0, 0, 1)
    else forwardVec.normalize()
    rightVec.crossVectors(surfNormal, forwardVec).normalize()
    forwardVec.crossVectors(rightVec, surfNormal).normalize()
    rotMat.makeBasis(rightVec, surfNormal, forwardVec)
    out.setFromRotationMatrix(rotMat)
  }

  // -------------------------------------------------------------------------
  // 1. Spawn 3 Cohesive Chacma Baboon Troops (5–8 each, strictly separated >= 340 m)
  // -------------------------------------------------------------------------
  const TROOP_TOTAL = 3
  const MIN_TROOP_SEPARATION = 340
  const ROOF_INSET = 0.72 // Strict safe inset inside roof eaves
  const baboons: BaboonAgent[] = []
  const troops: TroopSummary[] = []
  const usedRoofIds = new Set<number>()

  function isNearOtherTroop(x: number, z: number, minDist = MIN_TROOP_SEPARATION) {
    const m2 = minDist * minDist
    for (let i = 0; i < troops.length; i++) {
      const a = troops[i].anchor
      const dx = a.x - x
      const dz = a.z - z
      if (dx * dx + dz * dz < m2) return true
    }
    return false
  }

  function makeTroopRoles(): ('male' | 'female' | 'juvenile')[] {
    const count = 5 + Math.floor(rng() * 4) // 5–8 baboons per troop
    const list: ('male' | 'female' | 'juvenile')[] = []
    const numMales = count >= 7 ? 2 : 1
    const numJuvs = count >= 6 ? (rng() < 0.55 ? 2 : 1) : 1
    for (let i = 0; i < numMales; i++) list.push('male')
    for (let i = 0; i < numJuvs; i++) list.push('juvenile')
    while (list.length < count) list.push('female')
    return list
  }

  // Pre-filter residential non-commercial houses with ample safe roof area once for all troops
  const roofCandidates: { idx: number; c: BuildingCollider; cx: number; cz: number }[] = []
  if (roofMeshes.length && colliders.length) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i]
      const cx = (c.minX + c.maxX) * 0.5
      const cz = (c.minZ + c.maxZ) * 0.5
      if (commercial(cx, cz)) continue
      if (cx > boundary.limit(cz) - 18) continue
      if (cx < bounds.west + 80 || cx > bounds.east - 80 || cz < bounds.north + 80 || cz > bounds.south - 80) continue
      const w = c.maxX - c.minX
      const d = c.maxZ - c.minZ
      if (w < 6.5 || d < 6.5) continue
      const area = ringArea(c.ring)
      if (area < 55 || area > 380) continue
      roofCandidates.push({ idx: i, c, cx, cz })
    }
  }

  function validRoofPoint(x: number, z: number, home: RoofHome, out: SurfaceHit): boolean {
    if (!pointInRing(x, z, home.collider.ring)) return false
    if (minEdgeDistance(x, z, home.collider.ring) < ROOF_INSET) return false
    if (!raycastRoofDown(x, z, home.tris, out)) return false
    if (out.ny < 0.72) return false
    if (out.y < height(x, z) + 2.1) return false
    return true
  }

  function validRoofSegment(ax: number, az: number, bx: number, bz: number, home: RoofHome): boolean {
    const steps = Math.max(3, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6))
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      if (!validRoofPoint(ax + (bx - ax) * t, az + (bz - az) * t, home, hitScratch)) return false
    }
    return true
  }

  function pickRoofWaypoint(home: RoofHome, fromX: number, fromZ: number): { x: number; z: number } | null {
    const b = home.collider
    for (let attempt = 0; attempt < 28; attempt++) {
      const x = b.minX + ROOF_INSET + rng() * Math.max(0.2, b.maxX - b.minX - ROOF_INSET * 2)
      const z = b.minZ + ROOF_INSET + rng() * Math.max(0.2, b.maxZ - b.minZ - ROOF_INSET * 2)
      if (Math.hypot(x - fromX, z - fromZ) < 1.1) continue
      if (validRoofSegment(fromX, fromZ, x, z, home)) return { x, z }
    }
    return null
  }

  function trySpawnRooftopTroop(troopId: number): boolean {
    if (!roofCandidates.length) return false
    const eligible = roofCandidates.filter(
      (c) => !usedRoofIds.has(c.idx) && !isNearOtherTroop(c.cx, c.cz, MIN_TROOP_SEPARATION),
    )
    if (!eligible.length) return false

    const roles = makeTroopRoles()
    const anchor = { x: 0, y: 0, z: 0 }

    // Try up to 60 random candidate anchors until one has verified roof triangles
    for (let tries = 0; tries < 60; tries++) {
      const pick = eligible[Math.floor(rng() * eligible.length)]
      const anchorTris = extractRoofTrianglesInBox(roofMeshes, pick.c.minX, pick.c.maxX, pick.c.minZ, pick.c.maxZ)
      if (anchorTris.length < 4) continue

      const anchorHome: RoofHome = { id: pick.idx, collider: pick.c, tris: anchorTris, cx: pick.cx, cz: pick.cz }
      let anchorValid = false
      for (let k = 0; k < 20; k++) {
        const rx = pick.c.minX + ROOF_INSET + rng() * Math.max(0.2, pick.c.maxX - pick.c.minX - ROOF_INSET * 2)
        const rz = pick.c.minZ + ROOF_INSET + rng() * Math.max(0.2, pick.c.maxZ - pick.c.minZ - ROOF_INSET * 2)
        if (validRoofPoint(rx, rz, anchorHome, hitScratch)) {
          anchorValid = true
          anchor.x = rx
          anchor.y = hitScratch.y
          anchor.z = rz
          break
        }
      }
      if (!anchorValid) continue

      // Gather up to 2 adjacent residential roofs within 23 m so the troop clusters tightly on 1–3 houses
      const homes: RoofHome[] = [anchorHome]
      const nearby = eligible
        .filter((o) => o.idx !== pick.idx && Math.hypot(o.cx - pick.cx, o.cz - pick.cz) <= 23)
        .sort((a, b) => Math.hypot(a.cx - pick.cx, a.cz - pick.cz) - Math.hypot(b.cx - pick.cx, b.cz - pick.cz))
      const maxHomes = 1 + Math.floor(rng() * 3) // 1–3 adjacent houses
      for (const n of nearby) {
        if (homes.length >= maxHomes) break
        const tris = extractRoofTrianglesInBox(roofMeshes, n.c.minX, n.c.maxX, n.c.minZ, n.c.maxZ)
        if (tris.length < 4) continue
        const h: RoofHome = { id: n.idx, collider: n.c, tris, cx: n.cx, cz: n.cz }
        for (let k = 0; k < 12; k++) {
          const rx = n.c.minX + ROOF_INSET + rng() * Math.max(0.2, n.c.maxX - n.c.minX - ROOF_INSET * 2)
          const rz = n.c.minZ + ROOF_INSET + rng() * Math.max(0.2, n.c.maxZ - n.c.minZ - ROOF_INSET * 2)
          if (validRoofPoint(rx, rz, h, hitScratch)) {
            homes.push(h)
            break
          }
        }
      }

      const placedMembers: BaboonAgent[] = []
      // Spawn each troop member on one of the 1–3 roofs with spacing >= 1.15 m
      for (let i = 0; i < roles.length; i++) {
        const role = roles[i]
        const scale =
          role === 'male'
            ? 0.96 + rng() * 0.1
            : role === 'female'
              ? 0.75 + rng() * 0.09
              : 0.5 + rng() * 0.08
        const home = homes[i % homes.length]
        let placed = false
        for (let attempt = 0; attempt < 45; attempt++) {
          const b = home.collider
          const x = b.minX + ROOF_INSET + rng() * Math.max(0.2, b.maxX - b.minX - ROOF_INSET * 2)
          const z = b.minZ + ROOF_INSET + rng() * Math.max(0.2, b.maxZ - b.minZ - ROOF_INSET * 2)
          if (!validRoofPoint(x, z, home, hitScratch)) continue
          if (placedMembers.some((other) => Math.hypot(other.x - x, other.z - z) < 1.15)) continue

          const spawnY = hitScratch.y
          const spawnNx = hitScratch.nx
          const spawnNy = hitScratch.ny
          const spawnNz = hitScratch.nz

          const rig = buildBaboonRig(mats, geos, role, scale, baboonAsset)
          const yaw = rng() * Math.PI * 2
          const quat = new T.Quaternion()
          computeSurfaceQuat(spawnNx, spawnNy, spawnNz, yaw, quat)
          rig.root.position.set(x, spawnY, z)
          rig.root.quaternion.copy(quat)
          group.add(rig.root)

          const wp = pickRoofWaypoint(home, x, z)
          const startRest = rng() < 0.46 || !wp
          placedMembers.push({
            troopId,
            rig,
            role,
            mode: 'rooftop',
            home,
            anchorX: anchor.x,
            anchorZ: anchor.z,
            x,
            y: spawnY,
            z,
            nx: spawnNx,
            ny: spawnNy,
            nz: spawnNz,
            yaw,
            state: startRest ? 'rest' : 'walk',
            stateTimer: startRest ? 4 + rng() * 12 : 4 + rng() * 8,
            walkSpeed: (0.4 + rng() * 0.35) * (role === 'juvenile' ? 0.85 : 1),
            gaitPhase: rng() * Math.PI * 2,
            sitBlend: startRest ? 1 : 0,
            targetX: wp ? wp.x : x,
            targetZ: wp ? wp.z : z,
            headPhase: rng() * Math.PI * 2,
            foragePhase: rng() * Math.PI * 2,
            quat,
          })
          placed = true
          break
        }
        if (!placed && placedMembers.length >= 5) break
      }
      if (placedMembers.length >= 5) {
        for (const h of homes) usedRoofIds.add(h.id)
        for (const m of placedMembers) baboons.push(m)
        troops.push({ id: troopId, mode: 'rooftop', anchor, count: placedMembers.length })
        return true
      }
      // Clean up partial failure and retry another house
      for (const b of placedMembers) group.remove(b.rig.root)
    }
    return false
  }

  function validMountainPoint(x: number, z: number, out: SurfaceHit): boolean {
    if (x < bounds.west + 80 || x > bounds.east - 80 || z < bounds.north + 80 || z > bounds.south - 80) return false
    if (x > boundary.limit(z) - 24) return false
    if (coastDistance(x, z) < 45) return false
    if (distToRiver(x, z) < 35) return false
    if (isNearBuilding(x, z, 18)) return false
    const rc = roadClearance(x, z)
    if (rc.minEdge < 14) return false
    sampleTerrainSurface(x, z, out)
    if (out.y < 42 || out.y > 315) return false
    if (out.ny < 0.74) return false
    return true
  }

  function pickMountainWaypoint(anchorX: number, anchorZ: number, fromX: number, fromZ: number) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = rng() * Math.PI * 2
      const r = 4 + rng() * 16
      const x = anchorX + Math.cos(a) * r
      const z = anchorZ + Math.sin(a) * r
      if (Math.hypot(x - fromX, z - fromZ) < 2.2) continue
      if (validMountainPoint(x, z, hitScratch)) return { x, z }
    }
    return null
  }

  function spawnMountainTroop(troopId: number) {
    const roles = makeTroopRoles()
    const anchor = { x: 0, y: 0, z: 0 }
    // Choose Hangklip flanks (south) or Kogelberg foothills (north/east above village)
    const zones: [number, number, number, number][] = [
      [-950, 420, 680, 1780], // Cape Hangklip flanks & ridges
      [-150, 950, -1850, -1080], // Northern Kogelberg foothills above Buffels Valley
      [550, 1750, -250, 680], // Upper eastern foothills inside R44
      [150, 1250, 680, 1650], // South-eastern Hangklip / Brodie Link ridges
    ]
    let anchorFound = false
    for (let tries = 0; tries < 360; tries++) {
      const [x0, x1, z0, z1] = zones[Math.floor(rng() * zones.length)]
      const x = x0 + rng() * (x1 - x0)
      const z = z0 + rng() * (z1 - z0)
      if (isNearOtherTroop(x, z, MIN_TROOP_SEPARATION)) continue
      if (!validMountainPoint(x, z, hitScratch)) continue
      if (!raycastTerrainAtSpawn(x, z, hitScratch) || hitScratch.ny < 0.74) continue
      anchor.x = x
      anchor.y = hitScratch.y
      anchor.z = z
      anchorFound = true
      break
    }
    if (!anchorFound) {
      // Distinct well-separated safe mountain fallbacks (> 1 km apart)
      const fallbacks: [number, number][] = [
        [-360, 920],
        [480, -1420],
        [1180, 260],
      ]
      const [fx, fz] =
        fallbacks.find(([x, z]) => !isNearOtherTroop(x, z, MIN_TROOP_SEPARATION)) ??
        fallbacks[troopId % fallbacks.length]
      anchor.x = fx
      anchor.z = fz
      raycastTerrainAtSpawn(anchor.x, anchor.z, hitScratch)
      anchor.y = hitScratch.y
    }

    const placedMembers: BaboonAgent[] = []
    for (let i = 0; i < roles.length; i++) {
      const role = roles[i]
      const scale =
        role === 'male'
          ? 0.96 + rng() * 0.1
          : role === 'female'
            ? 0.75 + rng() * 0.09
            : 0.5 + rng() * 0.08

      for (let attempt = 0; attempt < 55; attempt++) {
        const a = rng() * Math.PI * 2
        const r = 2 + rng() * 19
        const x = anchor.x + Math.cos(a) * r
        const z = anchor.z + Math.sin(a) * r
        if (!validMountainPoint(x, z, hitScratch)) continue
        if (!raycastTerrainAtSpawn(x, z, hitScratch) || hitScratch.ny < 0.72) continue
        if (placedMembers.some((other) => Math.hypot(other.x - x, other.z - z) < 1.8)) continue

        const spawnY = hitScratch.y
        const spawnNx = hitScratch.nx
        const spawnNy = hitScratch.ny
        const spawnNz = hitScratch.nz

        const rig = buildBaboonRig(mats, geos, role, scale, baboonAsset)
        const yaw = rng() * Math.PI * 2
        const quat = new T.Quaternion()
        computeSurfaceQuat(spawnNx, spawnNy, spawnNz, yaw, quat)
        rig.root.position.set(x, spawnY, z)
        rig.root.quaternion.copy(quat)
        group.add(rig.root)

        const wp = pickMountainWaypoint(anchor.x, anchor.z, x, z)
        const startRest = rng() < 0.44 || !wp
        placedMembers.push({
          troopId,
          rig,
          role,
          mode: 'mountain',
          home: null,
          anchorX: anchor.x,
          anchorZ: anchor.z,
          x,
          y: spawnY,
          z,
          nx: spawnNx,
          ny: spawnNy,
          nz: spawnNz,
          yaw,
          state: startRest ? 'rest' : 'walk',
          stateTimer: startRest ? 4 + rng() * 11 : 5 + rng() * 9,
          walkSpeed: (0.45 + rng() * 0.4) * (role === 'juvenile' ? 0.85 : 1),
          gaitPhase: rng() * Math.PI * 2,
          sitBlend: startRest ? 1 : 0,
          targetX: wp ? wp.x : x,
          targetZ: wp ? wp.z : z,
          headPhase: rng() * Math.PI * 2,
          foragePhase: rng() * Math.PI * 2,
          quat,
        })
        break
      }
    }
    for (const m of placedMembers) baboons.push(m)
    troops.push({ id: troopId, mode: 'mountain', anchor, count: placedMembers.length })
  }

  for (let troopId = 0; troopId < TROOP_TOTAL; troopId++) {
    const desiredMode: BaboonMode = forcedMode ?? (rng() < 0.5 ? 'rooftop' : 'mountain')
    if (desiredMode === 'rooftop') {
      if (!trySpawnRooftopTroop(troopId)) {
        spawnMountainTroop(troopId)
      }
    } else {
      spawnMountainTroop(troopId)
    }
  }

  const baboonMode: BaboonMode = troops[0]?.mode ?? 'mountain'
  const troopAnchor = troops[0]?.anchor ?? { x: 0, y: 0, z: 0 }

  // -------------------------------------------------------------------------
  // 2. Spawn 100 Solitary Cape Tortoises (never spawning together, true scale)
  // -------------------------------------------------------------------------
  const tortoises: TortoiseAgent[] = []
  const TARGET_TORTOISES = 100
  const PREFERRED_TORTOISE_SEPARATION = 48
  const FLOOR_TORTOISE_SEPARATION = 38 // Always > 2 × max meander radius (11 m) so tortoises never meet

  function validTortoisePoint(x: number, z: number, out: SurfaceHit): boolean {
    if (x < -1450 || x > 1450 || z < -1150 || z > 950) return false
    if (x > boundary.limit(z) - 18) return false
    if (commercial(x, z)) return false
    // Strictly exclude ocean shoreline (y < 2.2 m), rocky surf, and steep mountain cliffs
    if (coastDistance(x, z) < 28) return false
    if (distToRiver(x, z) < 18) return false
    if (riverBank(x, z) < 5) return false
    if (isNearBuilding(x, z, 2.0)) return false
    const rc = roadClearance(x, z)
    if (rc.onPaved || rc.onAnyRoad) return false
    sampleTerrainSurface(x, z, out)
    if (out.y < 2.5 || out.y > 48) return false
    if (out.ny < 0.88) return false
    return true
  }

  // Primarily angulate tortoises (~93%) with a small natural scatter of common padlopers (~7%)
  const padloperCount = 5 + Math.floor(rng() * 4)
  for (let i = 0; i < TARGET_TORTOISES; i++) {
    const species: 'angulate' | 'padloper' = i < padloperCount ? 'padloper' : 'angulate'
    const shellLength =
      species === 'angulate' ? 0.22 + rng() * 0.1 : 0.1 + rng() * 0.04

    for (let attempt = 0; attempt < 420; attempt++) {
      const relaxed = attempt >= 240
      const minSep = relaxed ? FLOOR_TORTOISE_SEPARATION : PREFERRED_TORTOISE_SEPARATION
      const shrubMargin = relaxed ? 1.15 : 1.85
      let x = 0,
        z = 0
      if (attempt < 140 && roads.length) {
        // Open sandy/gravel road verges (0.6–1.65 m off residential road edge)
        const seg = roads[Math.floor(rng() * roads.length)]
        if (seg.main && attempt < 95) continue
        const t = rng()
        const side = rng() < 0.5 ? -1 : 1
        const dx = seg.b.x - seg.a.x,
          dz = seg.b.y - seg.a.y
        const len = Math.hypot(dx, dz) || 1
        const offset = (seg.half + 0.6 + rng() * 1.05) * side
        x = seg.a.x + dx * t + (-dz / len) * offset
        z = seg.a.y + dz * t + (dx / len) * offset
      } else {
        // Open lower coastal scrub, fynbos plot edges & upper dune fringes across Pringle Bay basin
        x = -1420 + rng() * 2840
        z = -1120 + rng() * 2040
      }

      if (!validTortoisePoint(x, z, hitScratch)) continue
      if (isNearShrub(x, z, shrubMargin)) continue
      const minSep2 = minSep * minSep
      let tooClose = false
      for (let j = 0; j < tortoises.length; j++) {
        const dx = tortoises[j].x - x
        const dz = tortoises[j].z - z
        if (dx * dx + dz * dz < minSep2) {
          tooClose = true
          break
        }
      }
      if (tooClose) continue

      const rig = buildTortoiseRig(mats, geos, species, shellLength)
      const yaw = rng() * Math.PI * 2
      const quat = new T.Quaternion()
      computeSurfaceQuat(hitScratch.nx, hitScratch.ny, hitScratch.nz, yaw, quat)
      rig.root.position.set(x, hitScratch.y, z)
      rig.root.quaternion.copy(quat)
      group.add(rig.root)

      const startPause = rng() < 0.52
      tortoises.push({
        rig,
        species,
        homeX: x,
        homeZ: z,
        radius: 4.5 + rng() * 6.5, // 4.5–11 m local meander (strictly < half min separation)
        x,
        y: hitScratch.y,
        z,
        nx: hitScratch.nx,
        ny: hitScratch.ny,
        nz: hitScratch.nz,
        yaw,
        state: startPause ? 'pause' : 'crawl',
        stateTimer: startPause ? 5 + rng() * 15 : 8 + rng() * 16,
        crawlSpeed: 0.032 + rng() * 0.036, // Very slow: 0.032–0.068 m/s
        gaitPhase: rng() * Math.PI * 2,
        headPhase: rng() * Math.PI * 2,
        headExtend: startPause ? 0.5 : 1,
        turnRate: (rng() - 0.5) * 0.14,
        quat,
      })
      break
    }
  }

  // -------------------------------------------------------------------------
  // Animation Helpers & Per-Frame Allocation-Free Update
  // -------------------------------------------------------------------------
  function shortestAngle(from: number, to: number) {
    let d = (to - from) % (Math.PI * 2)
    if (d > Math.PI) d -= Math.PI * 2
    if (d < -Math.PI) d += Math.PI * 2
    return d
  }

  function updateBaboon(b: BaboonAgent, dt: number) {
    b.stateTimer -= dt
    b.headPhase += dt
    b.foragePhase += dt

    if (b.state === 'walk') {
      const dx = b.targetX - b.x
      const dz = b.targetZ - b.z
      const dist = Math.hypot(dx, dz)

      if (dist < 0.35 || b.stateTimer <= 0) {
        b.state = 'rest'
        b.stateTimer = 5 + rng() * 12
      } else {
        const desiredYaw = Math.atan2(dx, dz)
        const dYaw = shortestAngle(b.yaw, desiredYaw)
        b.yaw += T.MathUtils.clamp(dYaw, -1.9 * dt, 1.9 * dt)

        const step = Math.min(dist, b.walkSpeed * dt)
        const nx = b.x + Math.sin(b.yaw) * step
        const nz = b.z + Math.cos(b.yaw) * step

        // Validate every single step against exact roof triangles or mountain slope
        let valid = false
        if (b.mode === 'rooftop' && b.home) {
          valid = validRoofPoint(nx, nz, b.home, hitScratch)
        } else {
          valid = validMountainPoint(nx, nz, hitScratch)
        }

        if (valid) {
          b.x = nx
          b.z = nz
          b.y = hitScratch.y
          b.nx = hitScratch.nx
          b.ny = hitScratch.ny
          b.nz = hitScratch.nz
          b.gaitPhase += (step / Math.max(0.25, b.rig.scale * 0.48)) * Math.PI
        } else {
          // Turn cleanly back toward a safe waypoint rather than ever stepping off an edge
          const nextWp =
            b.mode === 'rooftop' && b.home
              ? pickRoofWaypoint(b.home, b.x, b.z)
              : pickMountainWaypoint(b.anchorX, b.anchorZ, b.x, b.z)
          if (nextWp) {
            b.targetX = nextWp.x
            b.targetZ = nextWp.z
          } else {
            b.state = 'rest'
            b.stateTimer = 5 + rng() * 9
          }
        }
      }
    } else if (b.stateTimer <= 0) {
      const nextWp =
        b.mode === 'rooftop' && b.home
          ? pickRoofWaypoint(b.home, b.x, b.z)
          : pickMountainWaypoint(b.anchorX, b.anchorZ, b.x, b.z)
      if (nextWp) {
        b.targetX = nextWp.x
        b.targetZ = nextWp.z
        b.state = 'walk'
        b.stateTimer = 6 + rng() * 10
      } else {
        b.stateTimer = 5 + rng() * 8
      }
    }

    // Smoothly blend between standing quadrupedal walk (sitBlend=0) and hunched sitting/foraging (sitBlend=1)
    const targetSit = b.state === 'rest' ? 1 : 0
    b.sitBlend += (targetSit - b.sitBlend) * Math.min(1, dt * 2.2)
    const sit = b.sitBlend
    const walkWeight = 1 - sit

    // Diagonal-sequence quadrupedal limb swings
    // Photorealistic GLB baboon: drive seamless organic vertex-shader stride, head-scan & tail sway
    if (b.rig.animUniform) {
      const scanYaw = Math.sin(b.headPhase * 0.62) * 0.34 * sit + Math.sin(b.headPhase * 0.38) * 0.1 * walkWeight
      b.rig.animUniform.value.set(b.gaitPhase, walkWeight, scanYaw, sit)
      b.rig.root.position.set(b.x, b.y, b.z)
      computeSurfaceQuat(b.nx, b.ny, b.nz, b.yaw, targetQuat)
      b.quat.slerp(targetQuat, Math.min(1, dt * 8))
      b.rig.root.quaternion.copy(b.quat)
      return
    }

    const sA = Math.sin(b.gaitPhase) * walkWeight
    const sB = Math.sin(b.gaitPhase + Math.PI) * walkWeight
    const liftA = Math.max(0, Math.cos(b.gaitPhase)) * walkWeight
    const liftB = Math.max(0, Math.cos(b.gaitPhase + Math.PI)) * walkWeight

    // Front arms: natural elbow flex walking; hunched forward with relaxed elbows resting on surface when seated
    b.rig.armL.rotation.x = sA * 0.38 + 0.08 * walkWeight - sit * 0.34
    b.rig.armR.rotation.x = sB * 0.38 + 0.08 * walkWeight - sit * 0.34
    b.rig.armL.rotation.z = sit * 0.09
    b.rig.armR.rotation.z = -sit * 0.09
    b.rig.foreL.rotation.x = -liftA * 0.44 - 0.12 * walkWeight + sit * 0.32
    b.rig.foreR.rotation.x = -liftB * 0.44 - 0.12 * walkWeight + sit * 0.32
    b.rig.armL.position.y = 0.51 - sit * 0.075
    b.rig.armR.position.y = 0.51 - sit * 0.075
    b.rig.armL.position.z = 0.22 - sit * 0.065
    b.rig.armR.position.z = 0.22 - sit * 0.065

    // Hind legs: opposite-diagonal swing walking; knees tucked forward/outward cleanly when seated (feet planted at y = 0)
    b.rig.legL.rotation.x = sB * 0.36 - 0.12 * walkWeight - sit * 1.24
    b.rig.legR.rotation.x = sA * 0.36 - 0.12 * walkWeight - sit * 1.24
    b.rig.legL.rotation.z = sit * 0.14
    b.rig.legR.rotation.z = -sit * 0.14
    b.rig.shinL.rotation.x = liftB * 0.42 + 0.18 * walkWeight + sit * 1.42
    b.rig.shinR.rotation.x = liftA * 0.42 + 0.18 * walkWeight + sit * 1.42
    b.rig.legL.position.y = 0.44 - sit * 0.215
    b.rig.legR.position.y = 0.44 - sit * 0.215
    b.rig.legL.position.z = -0.225 + sit * 0.075
    b.rig.legR.position.z = -0.225 + sit * 0.075

    // Torso bob walking, rounded hunched baboon sitting posture when resting
    const bob = Math.abs(Math.sin(b.gaitPhase)) * 0.02 * walkWeight
    b.rig.bodyPivot.position.y = 0.46 + bob - sit * 0.165
    b.rig.bodyPivot.position.z = -sit * 0.05
    b.rig.bodyPivot.rotation.x = -sit * 0.64

    // Head scanning & subtle foraging/grooming dips
    const scanYaw = Math.sin(b.headPhase * 0.65) * 0.42 * sit + Math.sin(b.headPhase * 0.4) * 0.12 * walkWeight
    const forageDip = Math.max(0, Math.sin(b.foragePhase * 0.9)) * 0.2 * sit
    b.rig.headPivot.rotation.y = scanYaw
    b.rig.headPivot.rotation.x = sit * 0.56 + forageDip + Math.sin(b.gaitPhase * 2) * 0.035 * walkWeight

    // Signature kinked drooping chacma tail: arches up (+X) then breaks sharply down (-X); settles gently behind when seated
    b.rig.tail1.rotation.y = Math.sin(b.gaitPhase * 0.8 + b.headPhase * 0.5) * 0.14
    b.rig.tail1.rotation.x = 0.54 - sit * 0.24
    b.rig.tail2.rotation.x = -1.72 + sit * 1.38
    b.rig.tail3.rotation.x = -0.2 + sit * 0.22

    // Ground position & smooth surface-normal orientation alignment
    b.rig.root.position.set(b.x, b.y, b.z)
    computeSurfaceQuat(b.nx, b.ny, b.nz, b.yaw, targetQuat)
    b.quat.slerp(targetQuat, Math.min(1, dt * 8))
    b.rig.root.quaternion.copy(b.quat)
  }

  function updateTortoise(t: TortoiseAgent, dt: number) {
    t.stateTimer -= dt
    t.headPhase += dt

    if (t.state === 'crawl') {
      if (t.stateTimer <= 0) {
        t.state = 'pause'
        t.stateTimer = 5 + rng() * 15 // Frequent 5–20 s stationary pauses
      } else {
        // Gentle meandering curve within local home radius
        const fromHomeX = t.x - t.homeX
        const fromHomeZ = t.z - t.homeZ
        const distHome = Math.hypot(fromHomeX, fromHomeZ)
        if (distHome > t.radius) {
          const backYaw = Math.atan2(-fromHomeX, -fromHomeZ)
          t.yaw += T.MathUtils.clamp(shortestAngle(t.yaw, backYaw), -0.65 * dt, 0.65 * dt)
        } else {
          t.yaw += t.turnRate * dt
          if (rng() < dt * 0.22) t.turnRate = (rng() - 0.5) * 0.22
        }

        const step = t.crawlSpeed * dt
        const nx = t.x + Math.sin(t.yaw) * step
        const nz = t.z + Math.cos(t.yaw) * step

        if (validTortoisePoint(nx, nz, hitScratch)) {
          t.x = nx
          t.z = nz
          t.y = hitScratch.y
          t.nx = hitScratch.nx
          t.ny = hitScratch.ny
          t.nz = hitScratch.nz
          t.gaitPhase += (step / Math.max(0.06, t.rig.shellLength * 0.32)) * Math.PI
        } else {
          // Smoothly steer away from building walls, roads, water, or steep edges
          t.yaw += (t.turnRate >= 0 ? 1 : -1) * 0.85 * dt
          t.turnRate = -t.turnRate || 0.16
        }
      }
    } else if (t.stateTimer <= 0) {
      t.state = 'crawl'
      t.stateTimer = 8 + rng() * 16
      t.turnRate = (rng() - 0.5) * 0.2
    }

    // Slow alternating leg gait aligned strictly to crawl motion
    const moving = t.state === 'crawl' ? 1 : 0
    const gA = Math.sin(t.gaitPhase) * 0.34 * moving
    const gB = Math.sin(t.gaitPhase + Math.PI) * 0.34 * moving
    t.rig.legFL.rotation.x = gA
    t.rig.legBR.rotation.x = gA
    t.rig.legFR.rotation.x = gB
    t.rig.legBL.rotation.x = gB

    // Subtle slow head extension/retraction & tiny look turns during pauses (unit local coords scaled by root.scale)
    const targetExt = t.state === 'crawl' ? 1.0 : 0.42 + 0.48 * (0.5 + 0.5 * Math.sin(t.headPhase * 0.45))
    t.headExtend += (targetExt - t.headExtend) * Math.min(1, dt * 1.4)
    t.rig.headPivot.position.z = 0.37 + 0.08 * t.headExtend
    t.rig.headPivot.rotation.y = Math.sin(t.headPhase * 0.52) * (t.state === 'pause' ? 0.36 : 0.12)
    t.rig.headPivot.rotation.x = Math.sin(t.headPhase * 0.35) * 0.09

    // Exact ground contact + smooth normal slerp while moving (skip redundant matrix work when stationary)
    if (moving) {
      t.rig.root.position.set(t.x, t.y, t.z)
      computeSurfaceQuat(t.nx, t.ny, t.nz, t.yaw, targetQuat)
      t.quat.slerp(targetQuat, Math.min(1, dt * 5))
      t.rig.root.quaternion.copy(t.quat)
    }
  }

  function update(rawDt: number) {
    // Clamp deltaTime so returning from a background tab never teleports animals off roofs/cliffs
    const dt = Math.min(0.08, Math.max(0, rawDt))
    if (dt <= 0) return
    for (let i = 0; i < baboons.length; i++) updateBaboon(baboons[i], dt)
    for (let i = 0; i < tortoises.length; i++) updateTortoise(tortoises[i], dt)
  }

  function getSnapshot(): WildlifeSnapshot {
    return {
      seed,
      baboonMode,
      troopAnchor: { ...troopAnchor },
      troops: troops.map((tr) => ({
        id: tr.id,
        mode: tr.mode,
        anchor: { ...tr.anchor },
        count: tr.count,
      })),
      baboons: baboons.map((b) => ({
        troopId: b.troopId,
        role: b.role,
        x: b.x,
        y: b.y,
        z: b.z,
        roofId: b.home?.id,
        normalY: b.ny,
        state: b.state,
      })),
      tortoises: tortoises.map((t) => ({
        species: t.species,
        shellLength: t.rig.shellLength,
        x: t.x,
        y: t.y,
        z: t.z,
        normalY: t.ny,
        state: t.state,
      })),
    }
  }

  function dispose() {
    scene.remove(group)
    for (const b of baboons) b.rig.disposeMat?.()
    mats.dispose()
    geos.dispose()
  }

  // Keep upVec referenced cleanly without unused lint noise
  void upVec

  return { update, getSnapshot, dispose }
}
