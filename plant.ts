import * as T from 'three'
import { random } from '../terrain/geography'
import { height } from '../terrain/land'

// Four growth habits, each with three independently drawn sprays.
// Alpha at the centre of the bottom row forms a continuous rooted stem.
export function shrubTexture() {
  const s = 512,
    canvas = document.createElement('canvas')
  canvas.width = 4 * s
  canvas.height = 3 * s
  const ctx = canvas.getContext('2d')!,
    rand = random(8317)
  function pigment(l: number, t: number) {
    return (
      'rgb(' +
      [Math.min(255, l * (242 + 13 * t)), Math.min(255, 248 * l), Math.min(255, (235 - 37 * t) * l)].join(
        ',',
      ) +
      ')'
    )
  }
  for (let species = 0; species < 4; species++)
    for (let layer = 0; layer < 3; layer++) {
      ctx.save()
      ctx.translate(s * species, s * layer)
      ctx.beginPath()
      ctx.rect(5, 5, 502, 507)
      ctx.clip()
      const grass = species === 0,
        heath = species === 2
      const wind = (rand() - 0.5) * 0.32
      const clusters = Array.from({ length: grass ? 10 : 7 }, (_, i) => {
        const u = (i - 3) / 3.25
        return { x: u * 0.77, y: (0.6 + rand() * 0.31) * (1 - 0.45 * u * u) }
      })
      for (let j = 0; j < (grass ? 395 : 330); j++) {
        const c = clusters[Math.floor(rand() * clusters.length)]
        const spread = rand() ** 0.62
        const x = grass ? rand() * 2 - 1 : c.x + (rand() - 0.5) * 0.39
        const y = grass ? (0.15 + spread * 0.78) * (1 - 0.64 * x * x) : c.y * (0.18 + 0.82 * spread)
        const root = 256 + x * 46,
          tx = 256 + 215 * (x + wind * y),
          ty = 511 - y * 487
        const bend = root + (tx - root) * 0.43
        const bright = (0.31 + rand() * 0.66) * (0.54 + y * 0.78) * (j < 135 ? 0.59 : 1)
        const dry = rand()
        ctx.beginPath()
        ctx.moveTo(root, 519)
        ctx.quadraticCurveTo(bend, ty + (grass ? -48 : 67), tx, ty)
        ctx.lineWidth = grass ? 0.9 + rand() * 1.9 : 1.4 + rand() * 2.3
        ctx.strokeStyle = grass ? pigment(bright, dry) : pigment(bright * 0.56, 1)
        ctx.stroke()
        if (grass) {
          if (rand() < 0.15) {
            ctx.fillStyle = pigment(bright * 1.55, 1)
            ctx.beginPath()
            ctx.ellipse(tx, ty, 1.65, 10, -x * 0.74, 0, Math.PI * 2)
            ctx.fill()
          }
          continue
        }
        // Branchlets carry opposing pairs of narrow leaves and bleached tips.
        for (let r = 0; r < 3; r++) {
          const angle = x * 0.69 + (rand() - 0.5) * 1.85
          const len = 12 + rand() * (heath ? 42 : 32)
          const dx = Math.sin(angle) * len,
            dy = -Math.cos(angle) * len
          ctx.beginPath()
          ctx.moveTo(tx, ty)
          ctx.lineTo(tx + dx, ty + dy)
          ctx.strokeStyle = pigment(bright * 0.8, dry)
          ctx.lineWidth = 1.8
          ctx.stroke()
          for (let k = 0; k < 10; k++) {
            const f = k / 10,
              a = angle + (k % 2 ? 1 : -1) * (0.54 + rand() * 0.64)
            const l = (heath ? 3 : 5) + rand() * 5
            ctx.fillStyle = pigment(bright * (0.67 + 0.55 * f + rand() * 0.39), dry)
            ctx.beginPath()
            ctx.ellipse(
              tx + dx * f + Math.sin(a) * l * 0.73,
              ty + dy * f - Math.cos(a) * l * 0.73,
              heath ? 1.3 : 2.35,
              l,
              a,
              0,
              Math.PI * 2,
            )
            ctx.fill()
          }
        }
      }
      // Transparent gutters prevent neighbouring base rows bleeding into sky.
      ctx.clearRect(0, 0, 512, 18)
      ctx.clearRect(0, 508, 512, 4)
      ctx.restore()
    }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// A splayed crown has volume from the side and above, without any camera-facing rotation.
export function sprays() {
  const p: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    normals: number[] = []
  for (let j = 0; j < 3; j++) {
    const angle = (j * Math.PI * 2) / 3,
      c = Math.cos(angle),
      s = Math.sin(angle)
    for (const y of [0, 1])
      for (const x of [-0.5, 0.5]) {
        p.push(x * c + y * 0.19 * s, y * (1 - j * 0.066), -x * s + y * 0.19 * c)
        normals.push(x * c + 0.34 * s, 0.68 + y * 0.4, -x * s + 0.34 * c)
        uv.push(x + 0.5, (y + 2 - j) / 3)
      }
    const k = j * 4
    indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  return g
}

// Keep the local origin on the rendered DEM triangle. A shear lets the base
// follow the hillside without leaning tall leaders fully into the slope.
export function rootPlant(
  matrix: T.Matrix4,
  x: number,
  z: number,
  w: number,
  h: number,
  yaw: number,
  soil?: number,
) {
  const r = Math.max(0.13, Math.min(0.6, w * 0.2))
  const dx = soil === undefined ? (height(x + r, z) - height(x - r, z)) / (2 * r) : 0
  const dz = soil === undefined ? (height(x, z + r) - height(x, z - r)) / (2 * r) : 0
  const sink = soil === undefined ? 0.121 + Math.min(h * 0.23, Math.hypot(dx, dz) * w * 0.12) : 0.12
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    tilt = h < 0.75 ? 0.69 : 0.42
  matrix.set(
    w * c,
    0,
    w * s,
    x,
    tilt * w * (c * dx - s * dz),
    h + sink * 0.83,
    tilt * w * (s * dx + c * dz),
    (soil ?? height(x, z)) - sink,
    -w * s,
    0,
    w * c,
    z,
    0,
    0,
    0,
    1,
  )
}

// Recycle a bounded set of deterministic 16 m patches around the viewer.
// Avoid allocating a dense grass layer across the entire 23 km² DEM.
export function understorey(
  scene: T.Scene,
  geometry: T.BufferGeometry,
  leaf: T.Material,
  depth: T.Material,
  allowed: (x: number, z: number) => boolean,
) {
  const side = 16,
    n = 5,
    limit = 480
  const cells = Array.from({ length: n * n }, () => {
    const mesh = new T.InstancedMesh(geometry, leaf, limit)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.name = 'Fynbos'
    mesh.count = 0
    mesh.castShadow = mesh.receiveShadow = true
    mesh.customDepthMaterial = depth
    scene.add(mesh)
    return { mesh, x: Infinity, z: Infinity }
  })
  const matrix = new T.Matrix4(),
    color = new T.Color()
  const palette = [0x9a9476, 0xa89268, 0x948559, 0x776b4c, 0x9d9c7d, 0x837f62]
  return (p: T.Vector3) => {
    const near = p.y - height(p.x, p.z) < 75
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const x = Math.floor(p.x / side) + i,
          z = Math.floor(p.z / side) + j
        const cell = cells[(((x % n) + n) % n) + n * (((z % n) + n) % n)],
          mesh = cell.mesh
        mesh.visible = near
        if (!near || (cell.x === x && cell.z === z)) continue
        cell.x = x
        cell.z = z
        const rand = random(Math.imul(x, 73913) ^ Math.imul(z, 193513))
        mesh.count = 0
        for (let k = 0; k < 96; k++) {
          const cx = (x + rand()) * side,
            cz = (z + rand()) * side
          const size = 0.115 + rand() ** 2.6 * 0.87
          const tint =
            size > 0.53
              ? [0x726849, 0x7d8058, 0x8b8b76, 0x8e705b][k % 4]
              : palette[Math.floor(rand() * palette.length)]
          for (let a = 0; a < 5; a++) {
            const px = cx + rand() * 1.9 - 0.95,
              pz = cz + rand() * 1.9 - 0.95
            if (!allowed(px, pz)) continue
            const h = size * (0.56 + rand() * 0.56)
            rootPlant(matrix, px, pz, h * (1.37 + rand() * 0.84), h, rand() * 6.28)
            mesh.setMatrixAt(mesh.count, matrix)
            mesh.setColorAt(mesh.count++, color.setHex(tint).multiplyScalar(0.72 + rand() * 0.53))
          }
        }
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        mesh.computeBoundingSphere()
      }
  }
}
