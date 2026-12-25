import * as T from 'three'
import { random } from '../terrain/geography'
import { bounds, coastDistance, height } from '../terrain/land'
import { commercial } from '../terrain/centre'
import { openBeach } from '../terrain/southernShore'
import type { Palette } from '../materials/world'
import type { RoadSegment } from './OsmRoads'
import {
  brush,
  gradeFoliageColor,
  groundTransform,
  milkwood,
  thicketDensity,
  vegetationMaterials,
} from './botany'

export type GardenPlot = {
  id: string
  ring: T.Vector2[]
  front: number
  residential: boolean
}

export type VegetationStats = {
  tier1Groundcover: number
  tier2MidShrubs: number
  tier3MilkwoodTrees: number
  totalBotanyInstances: number
  drawCalls: number
}

type InstanceRecord = {
  x: number
  z: number
  matrix: T.Matrix4
  color: T.Color
  variant: number
}

type PlotFootprint = {
  cx: number
  cz: number
  rad: number
  ring: T.Vector2[]
  residential: boolean
}

function pointToSegmentDistSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax
  const dz = bz - az
  const lenSq = dx * dx + dz * dz
  if (lenSq < 1e-6) return (px - ax) ** 2 + (pz - az) ** 2
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq))
  const cx = ax + t * dx
  const cz = az + t * dz
  return (px - cx) ** 2 + (pz - cz) ** 2
}

function pointInRing(px: number, pz: number, ring: T.Vector2[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x,
      zi = ring[i].y
    const xj = ring[j].x,
      zj = ring[j].y
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) {
      inside = !inside
    }
  }
  return inside
}

// Multi-tier Western Cape coastal vegetation using crossed curved alpha-cutout
// botanical cards and gnarled Milkwood InstancedMeshes with LOD switching.
export function plantGardens(
  scene: T.Scene,
  standard: Palette['standard'],
  gardens: GardenPlot[],
  shoulders: RoadSegment[],
  excluded: (x: number, z: number) => boolean,
  bank: (x: number, z: number) => number,
  _shade: (x: number, z: number, w: number, d: number, theta: number, opacity: number) => void,
  clockUniform?: { value: number },
) {
  const rand = random(94127)
  const { leaves, timber, depth } = vegetationMaterials(standard, clockUniform)

  // Spatial hash of building footprints for clean setback buffers around houses
  const CELL = 40
  const key = (cx: number, cz: number) => (cx + 16384) * 32768 + (cz + 16384)
  const plotGrid = new Map<number, PlotFootprint[]>()
  const plots: PlotFootprint[] = []

  for (const g of gardens) {
    if (g.ring.length < 3) continue
    let cx = 0,
      cz = 0
    for (const p of g.ring) {
      cx += p.x
      cz += p.y
    }
    cx /= g.ring.length
    cz /= g.ring.length
    let rad = 0
    for (const p of g.ring) rad = Math.max(rad, Math.hypot(p.x - cx, p.y - cz))
    const fp: PlotFootprint = { cx, cz, rad, ring: g.ring, residential: g.residential }
    plots.push(fp)
    const rCells = Math.ceil((rad + 6) / CELL)
    const gx0 = Math.floor(cx / CELL)
    const gz0 = Math.floor(cz / CELL)
    for (let dz = -rCells; dz <= rCells; dz++)
      for (let dx = -rCells; dx <= rCells; dx++) {
        const k = key(gx0 + dx, gz0 + dz)
        let list = plotGrid.get(k)
        if (!list) plotGrid.set(k, (list = []))
        list.push(fp)
      }
  }

  // Spatial hash of road segments for clean road clearance on tall trees
  const roadGrid = new Map<number, RoadSegment[]>()
  for (const seg of shoulders) {
    const minX = Math.floor((Math.min(seg.a.x, seg.b.x) - 10) / CELL)
    const maxX = Math.floor((Math.max(seg.a.x, seg.b.x) + 10) / CELL)
    const minZ = Math.floor((Math.min(seg.a.y, seg.b.y) - 10) / CELL)
    const maxZ = Math.floor((Math.max(seg.a.y, seg.b.y) + 10) / CELL)
    for (let gz = minZ; gz <= maxZ; gz++)
      for (let gx = minX; gx <= maxX; gx++) {
        const k = key(gx, gz)
        let list = roadGrid.get(k)
        if (!list) roadGrid.set(k, (list = []))
        list.push(seg)
      }
  }

  function clearOfBuildings(x: number, z: number, setback: number): boolean {
    const list = plotGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)))
    if (!list) return true
    const bufSq = setback * setback
    for (let i = 0; i < list.length; i++) {
      const fp = list[i]
      const maxR = fp.rad + setback
      const dx = x - fp.cx,
        dz = z - fp.cz
      if (dx * dx + dz * dz > maxR * maxR) continue
      if (pointInRing(x, z, fp.ring)) return false
      for (let e = 0; e < fp.ring.length; e++) {
        const a = fp.ring[e]
        const b = fp.ring[(e + 1) % fp.ring.length]
        if (pointToSegmentDistSq(x, z, a.x, a.y, b.x, b.y) < bufSq) return false
      }
    }
    return true
  }

  function clearOfRoads(x: number, z: number, setback: number): boolean {
    const list = roadGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)))
    if (!list) return true
    for (let i = 0; i < list.length; i++) {
      const s = list[i]
      const buf = s.half + setback
      if (pointToSegmentDistSq(x, z, s.a.x, s.a.y, s.b.x, s.b.y) < buf * buf) return false
    }
    return true
  }

  function inWorld(x: number, z: number) {
    return x > bounds.west + 30 && x < bounds.east - 30 && z > bounds.north + 30 && z < bounds.south - 30
  }

  function baseAllowed(x: number, z: number, minH: number, maxH: number): number | null {
    if (!inWorld(x, z) || excluded(x, z) || commercial(x, z) || openBeach(x, z)) return null
    if (bank(x, z) < 0.9) return null
    const y = height(x, z)
    if (y < minH || y > maxH) return null
    return y
  }

  const tier1: InstanceRecord[] = []
  const tier2: InstanceRecord[] = []
  const tier3: InstanceRecord[] = []

  // Spatial tree-spacing hash so mature Milkwoods interlock naturally without overlapping trunks
  const TREE_CELL = 8
  const treeGrid = new Map<number, { x: number; z: number }[]>()
  function treeTooClose(x: number, z: number, minDist: number) {
    const gx = Math.floor(x / TREE_CELL)
    const gz = Math.floor(z / TREE_CELL)
    const minSq = minDist * minDist
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const list = treeGrid.get(key(gx + dx, gz + dz))
        if (!list) continue
        for (let i = 0; i < list.length; i++) {
          const d2 = (list[i].x - x) ** 2 + (list[i].z - z) ** 2
          if (d2 < minSq) return true
        }
      }
    return false
  }
  function recordTree(x: number, z: number) {
    const k = key(Math.floor(x / TREE_CELL), Math.floor(z / TREE_CELL))
    let list = treeGrid.get(k)
    if (!list) treeGrid.set(k, (list = []))
    list.push({ x, z })
  }

  function addTier1(x: number, z: number, y: number, preferRestio: boolean) {
    const h = 0.3 + rand() ** 1.35 * 0.6 // 0.3m - 0.9m
    const sx = h * (1.25 + rand() * 0.78)
    const sz = sx * (0.82 + rand() * 0.36)
    const m = new T.Matrix4()
    groundTransform(m, x, z, sx, h, sz, rand() * Math.PI * 2, (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.14)
    const col = gradeFoliageColor(x, z, y, 1, rand, new T.Color())
    tier1.push({ x, z, matrix: m, color: col, variant: preferRestio || rand() < 0.58 ? 0 : 1 })
  }

  function addTier2(x: number, z: number, y: number, sheltered = false) {
    const h = (sheltered ? 1.15 : 1.0) + rand() ** 1.25 * (sheltered ? 1.35 : 1.45) // 1.0m - 2.5m
    const sx = h * (1.18 + rand() * 0.55)
    const sz = sx * (0.82 + rand() * 0.36)
    const m = new T.Matrix4()
    groundTransform(m, x, z, sx, h, sz, rand() * Math.PI * 2, (rand() - 0.5) * 0.12, (rand() - 0.5) * 0.12)
    const col = gradeFoliageColor(x, z, y, 2, rand, new T.Color())
    tier2.push({ x, z, matrix: m, color: col, variant: rand() < 0.42 ? 0 : 1 })
  }

  function addTier3(x: number, z: number, y: number) {
    const h = 3.5 + rand() ** 1.15 * 3.5 // 3.5m - 7.0m
    // Authentic broad, low-spreading Cape Milkwood canopy (diameter ~1.25x-1.65x height)
    const spread = 0.82 + rand() * 0.28
    const sx = h * spread
    const sz = sx * (0.86 + rand() * 0.28)
    const m = new T.Matrix4()
    groundTransform(m, x, z, sx, h, sz, rand() * Math.PI * 2, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08)
    const col = gradeFoliageColor(x, z, y, 3, rand, new T.Color())
    tier3.push({ x, z, matrix: m, color: col, variant: Math.floor(rand() * 4) })
    recordTree(x, z)
  }

  // -------------------------------------------------------------------------
  // 1. Road Verges & Sheltered Corridors -> Dense Tier 1 Restios + Tier 2 Scrub
  // -------------------------------------------------------------------------
  for (let i = 0; i < shoulders.length; i++) {
    const seg = shoulders[i]
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y)
    if (len < 1.5) continue
    const nx = -(seg.b.y - seg.a.y) / len
    const nz = (seg.b.x - seg.a.x) / len
    const steps = Math.max(1, Math.floor(len / 4.2))
    for (let s = 0; s < steps; s++) {
      const t = (s + rand()) / steps
      const rx = seg.a.x + (seg.b.x - seg.a.x) * t
      const rz = seg.a.y + (seg.b.y - seg.a.y) * t
      const dens = thicketDensity(rx, rz)
      if (rand() > 0.25 + dens * 0.72) continue

      for (const side of [-1, 1]) {
        const off = side * (seg.half + 0.9 + rand() * 4.8)
        const px = rx + nx * off + (rand() - 0.5) * 1.4
        const pz = rz + nz * off + (rand() - 0.5) * 1.4
        const y = baseAllowed(px, pz, 2.8, 125)
        if (y === null || !clearOfBuildings(px, pz, 1.25) || !clearOfRoads(px, pz, 0.5)) continue
        addTier1(px, pz, y, true)

        // Occasional companion mid-canopy coastal shrub behind verge tuft
        if (dens > 0.42 && rand() < 0.34) {
          const sx = rx + nx * (side * (seg.half + 2.8 + rand() * 5.8)) + (rand() - 0.5) * 2.2
          const sz = rz + nz * (side * (seg.half + 2.8 + rand() * 5.8)) + (rand() - 0.5) * 2.2
          const sy = baseAllowed(sx, sz, 3.6, 120)
          if (sy !== null && clearOfBuildings(sx, sz, 2.1) && clearOfRoads(sx, sz, 1.6)) {
            addTier2(sx, sz, sy, true)
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. Residential Plots -> Lush Canopy Pockets (Tier 3 Milkwoods + Tier 2 + Tier 1)
  //    Houses nestled inside organic foliage pockets with clean wall setbacks.
  // -------------------------------------------------------------------------
  for (let i = 0; i < plots.length; i++) {
    const fp = plots[i]
    if (!fp.residential) continue
    const plotDens = thicketDensity(fp.cx, fp.cz)

    // Tier 3: 2-5 mature Milkwoods nestled around sheltered residential plots (forming true coastal canopy pockets)
    const treeTries = plotDens > 0.25 ? 8 : 4
    for (let t = 0; t < treeTries; t++) {
      if (rand() > 0.42 + plotDens * 0.52) continue
      const ang = rand() * Math.PI * 2
      const dist = fp.rad + 3.2 + rand() * 17.5
      const x = fp.cx + Math.cos(ang) * dist
      const z = fp.cz + Math.sin(ang) * dist
      const y = baseAllowed(x, z, 4.6, 68)
      if (y === null) continue
      if (coastDistance(x, z) < 32) continue
      if (!clearOfBuildings(x, z, 3.0) || !clearOfRoads(x, z, 2.2)) continue
      if (treeTooClose(x, z, 4.8)) continue
      addTier3(x, z, y)

      // Lush understorey mid-shrubs & restios tucked naturally beneath/beside the Milkwood canopy
      for (let u = 0; u < 4; u++) {
        const ua = rand() * Math.PI * 2
        const ud = 1.6 + rand() * 4.2
        const ux = x + Math.cos(ua) * ud
        const uz = z + Math.sin(ua) * ud
        const uy = baseAllowed(ux, uz, 4.0, 74)
        if (uy !== null && clearOfBuildings(ux, uz, 1.85) && clearOfRoads(ux, uz, 1.4)) {
          if (u < 2) addTier2(ux, uz, uy, true)
          else addTier1(ux, uz, uy, false)
        }
      }
    }

    // Tier 2: Dense organic coastal scrub pockets framing residential gardens
    const shrubTries = 12 + Math.floor(plotDens * 16)
    for (let s = 0; s < shrubTries; s++) {
      if (rand() > 0.4 + plotDens * 0.54) continue
      const ang = rand() * Math.PI * 2
      const dist = fp.rad + 2.2 + rand() * 19
      const x = fp.cx + Math.cos(ang) * dist
      const z = fp.cz + Math.sin(ang) * dist
      const y = baseAllowed(x, z, 3.6, 95)
      if (y === null || !clearOfBuildings(x, z, 1.9) || !clearOfRoads(x, z, 1.4)) continue
      addTier2(x, z, y, true)
    }

    // Tier 1: Tufted fynbos/restios softening garden edges
    const tuftTries = 7 + Math.floor(plotDens * 8)
    for (let k = 0; k < tuftTries; k++) {
      const ang = rand() * Math.PI * 2
      const dist = fp.rad + 1.4 + rand() * 14
      const x = fp.cx + Math.cos(ang) * dist
      const z = fp.cz + Math.sin(ang) * dist
      const y = baseAllowed(x, z, 3.0, 95)
      if (y === null || !clearOfBuildings(x, z, 1.15)) continue
      addTier1(x, z, y, false)
    }
  }

  // -------------------------------------------------------------------------
  // 3. Coastal Fringe, Dune Margins, Buffels Wetland & Foothill Organic Thickets
  //    Multi-octave 2D thicket density clustering (zero uniform scatter).
  // -------------------------------------------------------------------------
  for (let i = 0; i < 28000; i++) {
    const x = -1920 + rand() * 3520
    const z = -1820 + rand() * 3240
    const dens = thicketDensity(x, z)
    if (dens < 0.22 || rand() > dens * 0.88) continue
    const y = baseAllowed(x, z, 2.9, 185)
    if (y === null) continue

    const cd = coastDistance(x, z)
    const rv = bank(x, z)

    // Tier 1: dense groundcover & restios along rocky edges, dunes & river margins
    if ((cd < 115 && y < 14) || (rv > 0.9 && rv < 24 && y < 24)) {
      if (clearOfBuildings(x, z, 1.2)) {
        addTier1(x, z, y, rv < 24 || cd < 65)
        if (dens > 0.42) {
          for (let c = 0; c < 2; c++) {
            const cx = x + (rand() - 0.5) * 2.6
            const cz = z + (rand() - 0.5) * 2.6
            const cy = baseAllowed(cx, cz, 2.8, 18)
            if (cy !== null && clearOfBuildings(cx, cz, 1.1)) addTier1(cx, cz, cy, true)
          }
        }
      }
      continue
    }

    // Tier 3: sheltered natural Milkwood groves in village greenbelts & lower sheltered ravines
    if (y >= 5.5 && y <= 58 && cd > 46 && dens > 0.56 && rand() < 0.16) {
      if (clearOfBuildings(x, z, 3.2) && clearOfRoads(x, z, 2.4) && !treeTooClose(x, z, 5.4)) {
        addTier3(x, z, y)
        continue
      }
    }

    // Tier 2: mid-canopy coastal scrub thickets across basin & lower mountain slopes
    if (y >= 4.0 && y <= 175 && clearOfBuildings(x, z, 2.0) && clearOfRoads(x, z, 1.6)) {
      addTier2(x, z, y, y < 38)
    }
  }

  // -------------------------------------------------------------------------
  // 4. Build Efficient InstancedMesh Batches with Distance LOD Switching
  // -------------------------------------------------------------------------
  const brushGeosNear = [brush(0, false), brush(1, false), brush(2, false), brush(3, false)]
  const brushGeosFar = [brush(2, true), brush(3, true)]
  const treeGeosNear = [0, 1, 2, 3].map((f) => milkwood(f, false))
  const treeGeosFar = [0, 1, 2, 3].map((f) => milkwood(f, true))

  let drawCalls = 0

  // Static InstancedMesh builder for Tier 1 groundcover (2 variants, culled beyond 280m)
  const tier1Meshes: T.InstancedMesh[] = []
  for (let v = 0; v < 2; v++) {
    const items = tier1.filter((it) => it.variant === v)
    if (!items.length) continue
    const mesh = new T.InstancedMesh(brushGeosNear[v], leaves, items.length)
    mesh.name = v === 0 ? 'Coastal restios (Tier 1)' : 'Fynbos groundcover (Tier 1)'
    for (let i = 0; i < items.length; i++) {
      mesh.setMatrixAt(i, items[i].matrix)
      mesh.setColorAt(i, items[i].color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.castShadow = false
    mesh.receiveShadow = true
    mesh.customDepthMaterial = depth
    mesh.computeBoundingSphere()
    scene.add(mesh)
    tier1Meshes.push(mesh)
    drawCalls++
  }

  // Dynamic LOD pool for Tier 2 (2 variants × near/far) and Tier 3 (4 forms × near/far × bark/crown)
  type LodPair = {
    items: InstanceRecord[]
    nearMesh: T.InstancedMesh
    farMesh: T.InstancedMesh
    nearBark?: T.InstancedMesh
    farBark?: T.InstancedMesh
    nearDistSq: number
    maxDistSq: number
  }

  const lodPairs: LodPair[] = []

  // Tier 2 Mid-Canopy Shrubs (variants 0 -> atlas tile 2, 1 -> atlas tile 3)
  for (let v = 0; v < 2; v++) {
    const items = tier2.filter((it) => it.variant === v)
    if (!items.length) continue
    const nearMesh = new T.InstancedMesh(brushGeosNear[v + 2], leaves, items.length)
    nearMesh.name = `Coastal scrub near (Tier 2.${v})`
    nearMesh.castShadow = true
    nearMesh.receiveShadow = true
    nearMesh.customDepthMaterial = depth
    nearMesh.count = 0

    const farMesh = new T.InstancedMesh(brushGeosFar[v], leaves, items.length)
    farMesh.name = `Coastal scrub far (Tier 2.${v})`
    farMesh.castShadow = false
    farMesh.receiveShadow = true
    farMesh.count = 0

    scene.add(nearMesh, farMesh)
    lodPairs.push({ items, nearMesh, farMesh, nearDistSq: 195 * 195, maxDistSq: 1100 * 1100 })
    drawCalls += 2
  }

  // Tier 3 Mature Milkwood / Coastal Trees (4 distinct gnarled forms, near & far LOD)
  const barkTint = new T.Color()
  for (let f = 0; f < 4; f++) {
    const items = tier3.filter((it) => it.variant === f)
    if (!items.length) continue
    const nearMesh = new T.InstancedMesh(treeGeosNear[f].crown, leaves, items.length)
    nearMesh.name = `Milkwood crown near (Tier 3.${f})`
    nearMesh.castShadow = true
    nearMesh.receiveShadow = true
    nearMesh.customDepthMaterial = depth
    nearMesh.count = 0

    const nearBark = new T.InstancedMesh(treeGeosNear[f].bark, timber, items.length)
    nearBark.name = `Milkwood bark near (Tier 3.${f})`
    nearBark.castShadow = true
    nearBark.receiveShadow = true
    nearBark.count = 0

    const farMesh = new T.InstancedMesh(treeGeosFar[f].crown, leaves, items.length)
    farMesh.name = `Milkwood crown far (Tier 3.${f})`
    farMesh.castShadow = true
    farMesh.receiveShadow = true
    farMesh.customDepthMaterial = depth
    farMesh.count = 0

    const farBark = new T.InstancedMesh(treeGeosFar[f].bark, timber, items.length)
    farBark.name = `Milkwood bark far (Tier 3.${f})`
    farBark.castShadow = false
    farBark.receiveShadow = true
    farBark.count = 0

    scene.add(nearMesh, nearBark, farMesh, farBark)
    lodPairs.push({
      items,
      nearMesh,
      farMesh,
      nearBark,
      farBark,
      nearDistSq: 220 * 220,
      maxDistSq: 2100 * 2100,
    })
    drawCalls += 4
  }

  const stats: VegetationStats = {
    tier1Groundcover: tier1.length,
    tier2MidShrubs: tier2.length,
    tier3MilkwoodTrees: tier3.length,
    totalBotanyInstances: tier1.length + tier2.length + tier3.length,
    drawCalls,
  }
  scene.userData.vegetationStats = stats

  // Throttled spatial LOD update (runs only when camera moves > 22 m)
  let lastKey = ''
  const update = (p: T.Vector3) => {
    const gx = Math.round(p.x / 22)
    const gz = Math.round(p.z / 22)
    const gy = Math.round(p.y / 30)
    const k = `${gx}/${gz}/${gy}`
    if (k === lastKey) return
    lastKey = k

    // Cull low groundcover when high in the air
    const showTier1 = p.y - height(p.x, p.z) < 165
    for (let i = 0; i < tier1Meshes.length; i++) tier1Meshes[i].visible = showTier1

    for (let li = 0; li < lodPairs.length; li++) {
      const lp = lodPairs[li]
      let nc = 0
      let fc = 0
      const items = lp.items
      for (let i = 0; i < items.length; i++) {
        const it = items[i]
        const dx = it.x - p.x
        const dz = it.z - p.z
        const d2 = dx * dx + dz * dz
        if (d2 > lp.maxDistSq) continue
        if (d2 < lp.nearDistSq) {
          lp.nearMesh.setMatrixAt(nc, it.matrix)
          lp.nearMesh.setColorAt(nc, it.color)
          if (lp.nearBark) {
            lp.nearBark.setMatrixAt(nc, it.matrix)
            lp.nearBark.setColorAt(nc, barkTint.setRGB(0.88, 0.84, 0.78))
          }
          nc++
        } else {
          lp.farMesh.setMatrixAt(fc, it.matrix)
          lp.farMesh.setColorAt(fc, it.color)
          if (lp.farBark) {
            lp.farBark.setMatrixAt(fc, it.matrix)
            lp.farBark.setColorAt(fc, barkTint.setRGB(0.84, 0.8, 0.75))
          }
          fc++
        }
      }
      lp.nearMesh.count = nc
      lp.nearMesh.visible = nc > 0
      lp.nearMesh.instanceMatrix.needsUpdate = true
      if (lp.nearMesh.instanceColor) lp.nearMesh.instanceColor.needsUpdate = true
      lp.nearMesh.computeBoundingSphere()

      lp.farMesh.count = fc
      lp.farMesh.visible = fc > 0
      lp.farMesh.instanceMatrix.needsUpdate = true
      if (lp.farMesh.instanceColor) lp.farMesh.instanceColor.needsUpdate = true
      lp.farMesh.computeBoundingSphere()

      if (lp.nearBark) {
        lp.nearBark.count = nc
        lp.nearBark.visible = nc > 0
        lp.nearBark.instanceMatrix.needsUpdate = true
        if (lp.nearBark.instanceColor) lp.nearBark.instanceColor.needsUpdate = true
        lp.nearBark.computeBoundingSphere()
      }
      if (lp.farBark) {
        lp.farBark.count = fc
        lp.farBark.visible = fc > 0
        lp.farBark.instanceMatrix.needsUpdate = true
        if (lp.farBark.instanceColor) lp.farBark.instanceColor.needsUpdate = true
        lp.farBark.computeBoundingSphere()
      }
    }
  }

  return update
}
