import * as T from 'three'
import { swashLevel } from '../controls/coastalLimit'
import { beachEnd, layReef, openBeach, oldHeadlandScatter } from './southernShore'
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { noise, random } from './geography'
import { height, offshoreDistance, bounds } from './land'
import type { Palette } from '../materials/world'

// Fractured Cape Table Mountain Sandstone outcrops: carved by tilted sedimentary
// bedding planes, steep cross-cutting joint cleavage faces, stepped strata ledges,
// and sharp ridged crags with crease-preserving normals (zero pillowy smoothing).
function outcrop(id: number, detail: number) {
  const g = new T.IcosahedronGeometry(1, detail)
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')

  // Seed a distinct set of oblique cleavage planes & dorsal ridge axes per variant (0..5)
  const rng = random(4109 + id * 7919)
  type Plane = [number, number, number, number]
  const planes: Plane[] = []

  // Tilted sedimentary dip & fractured upper cleavage planes:
  // Variants 0..3 form rough angular broken slabs & tilted blocky ledges;
  // Variants 4..5 form asymmetric jagged crags & broken ridges (never uniform pointy pyramids).
  const dipAngle = 0.24 + (id % 3) * 0.14 + rng() * 0.1
  const dipYaw = id * 1.07 + rng() * 0.5
  const dx = Math.cos(dipYaw),
    dz = Math.sin(dipYaw)
  const p1 = new T.Vector3(dx * Math.sin(dipAngle), Math.cos(dipAngle), dz * Math.sin(dipAngle)).normalize()
  planes.push([p1.x, p1.y, p1.z, 0.7 + rng() * 0.14])
  if (id < 4) {
    // Broad tilted upper cleavage shelf so outcrops have rough broken blocky tops & sharp shoulders
    const topTilt = 0.18 + rng() * 0.2
    const topYaw = dipYaw + 1.4 + rng() * 1.8
    const pTop = new T.Vector3(
      Math.cos(topYaw) * Math.sin(topTilt),
      Math.cos(topTilt),
      Math.sin(topYaw) * Math.sin(topTilt),
    ).normalize()
    planes.push([pTop.x, pTop.y, pTop.z, 0.64 + rng() * 0.14])
  } else {
    // Asymmetric opposing fracture face forming a rugged broken dorsal ridge
    const p2 = new T.Vector3(
      -dx * Math.sin(dipAngle + 0.28),
      Math.cos(dipAngle + 0.28),
      -dz * Math.sin(dipAngle + 0.28),
    ).normalize()
    planes.push([p2.x, p2.y, p2.z, 0.68 + rng() * 0.14])
  }

  // Secondary oblique shoulder cleavage planes & steep fractured vertical side walls
  const planeCount = 9 + (id % 3)
  for (let k = 0; k < planeCount; k++) {
    const az = (k / planeCount) * Math.PI * 2 + (rng() - 0.5) * 0.42
    const el = k % 3 === 0 ? 0.34 + rng() * 0.42 : -0.12 + rng() * 0.38
    const nx = Math.cos(el) * Math.cos(az)
    const ny = Math.sin(el)
    const nz = Math.cos(el) * Math.sin(az)
    const dist = (el > 0.3 ? 0.72 : 0.7) + rng() * 0.22
    planes.push([nx, ny, nz, dist])
  }

  // Variant shape archetype: 0-1 jagged fin/wedge, 2-3 stepped fractured slab, 4-5 sharp crag peak
  const archetype = id % 3
  const ridgeDirX = Math.cos(dipYaw + Math.PI * 0.5)
  const ridgeDirZ = Math.sin(dipYaw + Math.PI * 0.5)
  const a = g.attributes.position

  for (let i = 0; i < a.count; i++) {
    const ux = a.getX(i),
      uy = a.getY(i),
      uz = a.getZ(i)

    // Hard planar cleavage clipping (Voronoi-style polyhedral rock fracture)
    let r = 1.28
    for (let k = 0; k < planes.length; k++) {
      const p = planes[k]
      const d = ux * p[0] + uy * p[1] + uz * p[2]
      if (d > 0.12) {
        const hit = p[3] / d
        if (hit < r) r = hit
      }
    }

    // Tilted bedding coordinate for sharp stepped sedimentary strata ledges
    const bed = uy + (0.34 + 0.08 * archetype) * (ux * dx + uz * dz) + 0.14 * (ux * ridgeDirX + uz * ridgeDirZ)

    // Multi-octave sharp ridged-multifractal crags (peaked edges, no soft sine blobs)
    let ridge = 0,
      weight = 1
    for (let j = 0; j < 4; j++) {
      const freq = 2 ** j
      const n = noise(
        freq * (2.4 * ux + 0.65 * bed) + id * 7.1,
        freq * (2.6 * uz + 1.15 * bed) - id * 5.3,
      )
      const sharp = (1 - Math.abs(n)) ** 2.4
      ridge += ((sharp - 0.44) * weight) / freq
      weight = 0.35 + 0.65 * sharp
    }

    // Stepped jagged bedding fracture shelves (sharp sawtooth strata cuts)
    const band = bed * 4.1 + noise(ux * 2.8 + id, uz * 2.8) * 0.24
    const frac = band - Math.floor(band)
    const stepShelf = 0.145 * (smooth(frac) - frac)

    // Secondary angular chip/cleft modulation
    const chip = noise(5.8 * ux + id * 3, 5.8 * uz - 4.2 * uy)
    const fineRough = noise(11.5 * ux - id * 4, 11.5 * uz + 7.2 * uy)
    const cleft = -0.15 * Math.max(0, 0.24 - Math.abs(noise(3.1 * ux + id, 3.1 * uz + bed)))

    // Subtle uneven broken crest ridges (jagged natural sandstone silhouette, never needle peaks)
    const alongRidge = Math.abs(ux * dx + uz * dz)
    const crestMask = Math.max(0, uy + 0.12)
    const serration =
      id < 4
        ? 0.08 * crestMask * Math.abs(noise(5.4 * ux + id, 5.4 * uz))
        : 0.15 *
          crestMask *
          Math.max(0, 1 - alongRidge * 1.35) *
          (0.45 + 0.65 * Math.abs(noise(4.2 * (ux * ridgeDirX + uz * ridgeDirZ) + id * 2, 2.8 * uy)))

    const disp = r * (1 + 0.25 * ridge + 0.095 * chip + 0.042 * fineRough + cleft) + serration
    const shearX = 0.14 * uy * dx
    const shearZ = 0.14 * uy * dz

    a.setXYZ(
      i,
      ux * disp + shearX + 0.13 * stepShelf * dx,
      uy * disp + stepShelf + (id >= 4 ? 0.07 * crestMask : 0.02 * crestMask),
      uz * disp + shearZ - 0.15 * stepShelf * dz,
    )
  }

  // Merge coincident vertices, then split normals along real geological fracture edges (> ~33°)
  // so cleavage edges stay crisp without showing flat triangle artifacts on broad faces.
  const indexed = mergeVertices(g, 1e-4)
  g.dispose()
  const creased = toCreasedNormals(indexed, 0.58)
  indexed.dispose()
  return creased
}
function smooth(x: number) {
  const t = Math.min(1, Math.max(0, (x - 0.46) * 10))
  return t * t * (3 - 2 * t)
}
type Rock = { matrix: T.Matrix4; color: T.Color; size: number; id: number; range: number }
export function coastalRocks(
  scene: T.Scene,
  { standard, uniforms }: Palette,
  blocked: (x: number, z: number) => boolean,
) {
  const variants = Array.from({ length: 6 }, (_, id) => [outcrop(id, 9), outcrop(id, 4), outcrop(id, 1)])
  const rand = random(18761)
  const entries: Rock[] = []
  let scatter = false
  const material = standard('sandstone', { roughness: 0.87 })
  function add(x: number, z: number, r: number, h: number, d: number, yaw: number, range: number) {
    if (x <= bounds.west || z <= bounds.north || x >= bounds.east || z >= bounds.south || blocked(x, z))
      return
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      y = height(x, z)
    const base = Math.min(
      y,
      height(x + c * r * 0.56, z - s * r * 0.56),
      height(x - c * r * 0.56, z + s * r * 0.56),
      height(x + s * d * 0.59, z + c * d * 0.59),
      height(x - s * d * 0.59, z - c * d * 0.59),
    )
    const pitch = (rand() - 0.5) * 0.22
    const roll = (rand() - 0.5) * 0.24
    const matrix = new T.Matrix4()
      .makeRotationFromEuler(new T.Euler(pitch, yaw, roll, 'YXZ'))
      .scale(new T.Vector3(r, h, d))
    matrix.setPosition(x, base - h * (0.16 + rand() * 0.18), z)
    const color = new T.Color().setRGB(0.71 + rand() * 0.49, 0.8 + rand() * 0.31, 0.76 + rand() * 0.34)
    const id = Math.floor(rand() * 6)
    if (scatter && openBeach(x + 1.25 * r, z)) return
    if (scatter && oldHeadlandScatter(x, z)) return
    entries.push({ matrix, color, size: r, id, range })
  }
  function ledge(x: number, z: number, r: number, h: number, d: number, yaw: number, range: number) {
    add(x, z, r, h, d, yaw, range)
    if (r < 0.66 || height(x, z) > 4 || offshoreDistance(x, z) > 9) return
    for (let j = 0; j < 3; j++) {
      const a = rand() * 6.28,
        s = rand() * 0.56 + 0.76
      const cx = x + r * s * Math.cos(a),
        cz = z + r * s * Math.sin(a)
      for (let k = 0; k < 7; k++) {
        const px = cx + rand() * 1.76 - 0.88,
          pz = cz + rand() * 1.76 - 0.88
        const w = 0.024 + rand() ** 3 * Math.min(0.48, 0.17 * r)
        add(
          px,
          pz,
          w,
          w * (0.41 + 0.53 * rand()),
          w * (0.44 + 0.44 * rand()),
          yaw + rand() * 1.42,
          34 + 130 * w,
        )
      }
    }
  }
  // One compact outcrop above the swash at Pirate Rock.
  for (const [x, z, r, h, d] of [
    [-303, -255, 2.46, 3.46, 1.47],
    [-305.3, -254.2, 1.67, 1.78, 1.08],
    [-300.8, -256.2, 1.78, 2.05, 1.28],
    [-299.3, -257.4, 1.6, 1.3, 0.95],
    [-302.3, -257.1, 1.14, 1.32, 0.79],
    [-307.2, -253.5, 1.32, 0.97, 0.76],
    [-309.1, -253.8, 1.16, 0.87, 0.75],
    [-300, -254.4, 1.2, 1.18, 0.95],
    [-304.1, -252.8, 1.04, 0.97, 0.84],
    [-298.1, -258.7, 0.91, 0.9, 0.71],
    [-306.8, -256.9, 0.68, 0.79, 0.49],
    [-308.4, -257.8, 0.71, 0.83, 0.61],
  ])
    ledge(x + 64, z - 10, r, h * 0.78, d, 0.38 + rand() * 0.37, 2000)
  scatter = true
  const n = 768,
    side = 96
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!
  const wake = new T.CanvasTexture(canvas)
  wake.flipY = false
  uniforms.rockWake.value = wake
  // Cross-section at mean swash level, taken from the actual indexed
  // geometry. Rasterise it only when the near-field tile changes.
  function trace(rock: Rock) {
    const m = rock.matrix.elements
    const section = (0.27 - m[13]) / m[5]
    if (section > 1.32 || section < -1.32) return
    const g = variants[rock.id][1],
      a = g.attributes.position,
      index = g.index ? g.index.array : null
    const triCount = index ? index.length : a.count
    for (let i = 0; i < triCount; i += 3) {
      let started = false
      for (let j = 0; j < 3; j++) {
        const b = index ? index[i + j] : i + j,
          e = index ? index[i + ((j + 1) % 3)] : i + ((j + 1) % 3),
          y = a.getY(b),
          v = a.getY(e)
        if (y > section === v > section) continue
        const t = (section - y) / (v - y),
          x = a.getX(b) * (1 - t) + a.getX(e) * t,
          z = a.getZ(b) * (1 - t) + a.getZ(e) * t
        const px = m[12] + x * m[0] + z * m[8],
          pz = m[14] + x * m[2] + z * m[10]
        if (started) ctx.lineTo(px, pz)
        else ctx.moveTo(px, pz)
        started = true
      }
    }
  }
  // A second channel stores a coarse height envelope for reflected rays
  // in the wet sand and shallow water. Keep the highest overlapping ledge.
  function envelope(rock: Rock) {
    const e = rock.matrix.elements
    const top = e[13] + e[5] * 0.92
    if (top <= 0 || e[13] > 3) return
    ctx.save()
    ctx.transform(e[0], e[2], e[8], e[10], e[12], e[14])
    const g = ctx.createRadialGradient(0, 0, 0.25, 0, 0, 0.94)
    g.addColorStop(0, 'rgb(0,' + Math.min(255, top * 52) + ',0)')
    g.addColorStop(0.62, 'rgb(0,' + Math.min(255, top * 39) + ',0)')
    g.addColorStop(1, 'black')
    ctx.fillStyle = g
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  const groups = variants.flatMap((v) => v.map(() => [] as Rock[]))
  const meshes: (T.InstancedMesh | undefined)[] = []
  let last = ''
  const update = (p: T.Vector3) => {
    const x = Math.round(p.x / 14) * 14,
      z = Math.round(p.z / 14) * 14,
      alt = Math.round(p.y / 14) * 14
    const key = [x, z, alt].join('/')
    if (key === last) return
    last = key
    for (const group of groups) group.length = 0
    ctx.resetTransform()
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, n, n)
    ctx.setTransform(n / side, 0, 0, n / side, n / 2 - (x * n) / side, n / 2 - (z * n) / side)
    ctx.globalCompositeOperation = 'lighten'
    ctx.beginPath()
    for (const item of entries) {
      const e = item.matrix.elements
      const dist = (x - e[12]) ** 2 + (z - e[14]) ** 2 + (alt - e[13]) ** 2
      if (dist > item.range ** 2) continue
      const lod =
        dist < (6 + item.size * 4.5) ** 2 && item.size > 0.7 ? 0 : dist < (18 + item.size * 30) ** 2 ? 1 : 2
      groups[item.id * 3 + lod].push(item)
      if (item.size > 0.12 && dist < 74 ** 2) {
        envelope(item)
        if (item.size > 0.52) trace(item)
      }
    }
    ctx.lineCap = 'round'
    for (const [width, shade] of [
      [2.7, 21],
      [1.87, 61],
      [1.19, 128],
      [0.61, 209],
      [0.29, 255],
    ]) {
      ctx.lineWidth = width
      ctx.strokeStyle = 'rgb(' + shade + ',0,0)'
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
    uniforms.wakeUV.value.set(x, z, 1 / side)
    wake.needsUpdate = true
    groups.forEach((list, j) => {
      let mesh = meshes[j]
      if (!mesh || mesh.instanceMatrix.count < list.length) {
        if (mesh) {
          scene.remove(mesh)
          mesh.dispose()
        }
        if (!list.length) return
        mesh = meshes[j] = new T.InstancedMesh(
          variants[Math.floor(j / 3)][j % 3],
          material,
          Math.ceil(list.length * 1.45),
        )
        mesh.name = 'Cape sandstone'
        scene.add(mesh)
        mesh.castShadow = j % 3 < 2
        mesh.receiveShadow = true
      }
      mesh.count = list.length
      mesh.visible = !!list.length
      for (let i = 0; i < list.length; i++) {
        mesh.setMatrixAt(i, list[i].matrix)
        mesh.setColorAt(i, list[i].color)
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
    })
  }
  function finish() {
    scatter = false
    const first = entries.length
    const stray = entries.filter(({ matrix }) => {
      const e = matrix.elements
      return openBeach(e[12], e[14]) && Math.hypot(e[12] + 239, e[14] + 265) > 12
    }).length
    layReef(add)
    // Keep one real exposed vertex per metre cell for navigation. This
    // includes the permanent reef fingers regardless of draw distance.
    const exposed = new Map<number, { x: number; z: number }>()
    for (const rock of entries) {
      if (rock.size < 0.72) continue
      const m = rock.matrix.elements
      if (m[13] + 1.4 * m[5] < swashLevel || m[13] > 2) continue
      const a = variants[rock.id][1].attributes.position
      for (let i = 0; i < a.count; i++) {
        if (m[13] + a.getY(i) * m[5] < swashLevel) continue
        const x = m[12] + a.getX(i) * m[0] + a.getZ(i) * m[8]
        const z = m[14] + a.getX(i) * m[2] + a.getZ(i) * m[10]
        const cell = Math.floor(x) * 8192 + Math.floor(z)
        if (!exposed.has(cell) && height(x, z) < swashLevel) exposed.set(cell, { x, z })
      }
    }
    scene.userData.exposedCoast = [...exposed.values()]
    // Near the camera we trace the actual cut through each rock. This
    // second, permanent map keeps breaker wakes visible from the air
    // across the entire rocky headland, Marine Drive, South Road & north coast.
    const atlas = document.createElement('canvas')
    atlas.width = 2048
    atlas.height = 4096
    const g = atlas.getContext('2d')!
    const reefMinX = -2048
    const reefSpanX = 1664
    const reefMinZ = -2240
    const reefSpanZ = 4480
    uniforms.reefUV.value.set(1 / reefSpanX, 1 / reefSpanZ, -reefMinX / reefSpanX, -reefMinZ / reefSpanZ)
    g.setTransform(
      atlas.width / reefSpanX,
      0,
      0,
      atlas.height / reefSpanZ,
      (-reefMinX * atlas.width) / reefSpanX,
      (-reefMinZ * atlas.height) / reefSpanZ,
    )
    g.globalCompositeOperation = 'lighten'
    const spread = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    spread.addColorStop(0, 'white')
    spread.addColorStop(0.53, '#dfdfdf')
    spread.addColorStop(1, 'black')
    let count = 0
    for (const item of entries.slice(first)) {
      const e = item.matrix.elements
      // Natural cohesive Cape Table Mountain Sandstone palette (zero pink/green outliers):
      // dark wet charcoal-brown intertidal/offshore stacks vs sun-bleached pale golden-buff upper outcrops.
      const topY = e[13] + e[5] * 0.72
      const dryBand = T.MathUtils.smoothstep(topY, 0.9, 2.25)
      // Deterministic per-rock warmth & value from its initial seeded RGB
      const lum = 0.82 + (item.color.r - 0.71) * 0.55
      const warm = T.MathUtils.clamp((item.color.g - 0.8) / 0.31, 0, 1)
      const dryR = lum * T.MathUtils.lerp(0.98, 1.12, warm)
      const dryG = lum * T.MathUtils.lerp(0.95, 0.99, warm)
      const dryB = lum * T.MathUtils.lerp(0.88, 0.78, warm)
      const wetMul = 0.44 * lum
      item.color.setRGB(
        T.MathUtils.lerp(wetMul * 0.98, dryR, dryBand),
        T.MathUtils.lerp(wetMul * 0.95, dryG, dryBand),
        T.MathUtils.lerp(wetMul * 0.92, dryB, dryBand),
      )
      if (e[13] > 0.92 || item.size < 0.7) continue
      if (e[12] < reefMinX + 4 || e[12] > reefMinX + reefSpanX - 4) continue
      const yaw = Math.atan2(e[2], e[0])
      g.save()
      g.translate(e[12], e[14])
      g.rotate(yaw)
      g.scale(item.size + 3.1, Math.hypot(e[8], e[10]) + 2.65)
      g.fillStyle = spread
      g.fillRect(-1, -1, 2, 2)
      g.restore()
      count++
    }
    const reef = new T.CanvasTexture(atlas)
    reef.flipY = false
    uniforms.reefMap.value = reef
    scene.userData.headland = {
      cutoff: beachEnd.toArray(),
      stray,
      ledges: entries.length - first,
      wakes: count,
    }
  }
  return { ledge, update, finish }
}
