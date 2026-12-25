import * as T from 'three'
import { noise, random, smooth } from '../terrain/geography'
import { height } from '../terrain/land'
import type { Palette } from '../materials/world'

const tau = 2 * Math.PI
const V = T.Vector3

// Multi-octave domain-warped 2D organic thicket density mask in [0, 1].
// Creates wind-swept fynbos bands, dense sheltered pockets, and natural clearings
// rather than uniform grid or flat random scatter.
export function thicketDensity(x: number, z: number): number {
  // Subtle SE coastal wind-shear domain warp
  const wx = x + noise(x * 0.0085 + 11.3, z * 0.0085 - 7.1) * 34
  const wz = z + noise(x * 0.0085 - 19.7, z * 0.0085 + 14.9) * 34
  // Rotated axis aligned with Pringle Bay's prevailing SE coastal wind
  const u = wx * 0.78 + wz * 0.62
  const v = -wx * 0.62 + wz * 0.78
  const macro = noise(u * 0.0055, v * 0.0095) * 0.5 + 0.5
  const meso = noise(wx * 0.022 + 5.1, wz * 0.022 - 3.7) * 0.5 + 0.5
  const micro = noise(x * 0.068 - 9.4, z * 0.068 + 6.2) * 0.5 + 0.5
  const combined = macro * 0.52 + meso * 0.33 + micro * 0.15
  // Contrast curve opens clearings while packing thickets richly
  return smooth(0.24, 0.76, combined)
}

// Elevation- and tier-aware Western Cape coastal foliage color grading.
// Sheltered village & lower gardens -> richer muted olive, sage, dusty coastal green.
// Higher mountain & exposed upper slopes -> desaturated, sun-baked grey-green, ochre & fynbos brown.
const VILLAGE_T1 = [0x6e7853, 0x80855f, 0x918c68, 0x737d5c, 0x867e60]
const VILLAGE_T2 = [0x546444, 0x62704e, 0x6f7b5b, 0x5c6a52, 0x7a715c, 0x667255]
const VILLAGE_T3 = [0x394b34, 0x42553a, 0x4b5d41, 0x3e5038, 0x506145]

const UPLAND_T1 = [0x948d6f, 0x9f9271, 0x88846c, 0x998766, 0x7f7d69]
const UPLAND_T2 = [0x7c7d63, 0x8b8467, 0x737660, 0x928265, 0x6f705c]
const UPLAND_T3 = [0x5c644b, 0x646a52, 0x565e47]

const _lowCol = new T.Color()
const _highCol = new T.Color()

export function gradeFoliageColor(
  x: number,
  z: number,
  y: number,
  tier: 1 | 2 | 3,
  rand: () => number,
  out: T.Color,
): T.Color {
  const patch = noise(x * 0.017, z * 0.017) * 0.5 + 0.5
  const elevBlend = smooth(28, 125, y + (patch - 0.5) * 24)

  const lowList = tier === 1 ? VILLAGE_T1 : tier === 2 ? VILLAGE_T2 : VILLAGE_T3
  const highList = tier === 1 ? UPLAND_T1 : tier === 2 ? UPLAND_T2 : UPLAND_T3
  _lowCol.setHex(lowList[Math.floor(rand() * lowList.length)])
  _highCol.setHex(highList[Math.floor(rand() * highList.length)])

  out.copy(_lowCol).lerp(_highCol, elevBlend)
  // Subtle individual brightness & warmth jitter for natural canopy richness
  const val = 0.84 + rand() * 0.3
  const warm = (rand() - 0.5) * 0.06
  out.r = Math.min(1.15, Math.max(0.05, out.r * (val + warm)))
  out.g = Math.min(1.15, Math.max(0.05, out.g * val))
  out.b = Math.min(1.15, Math.max(0.05, out.b * (val - warm * 0.6)))
  return out
}

const _euler = new T.Euler()
const _quat = new T.Quaternion()
const _pos = new T.Vector3()
const _scl = new T.Vector3()

// Strict terrain grounding: samples exact displaced terrain height(x, z) and local slope,
// sinking root bases 0.10m-0.25m (deeper on steep slopes) so nothing ever floats.
export function groundTransform(
  matrix: T.Matrix4,
  x: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  yaw: number,
  pitch: number,
  roll: number,
) {
  const r = Math.max(0.25, Math.min(1.4, Math.max(sx, sz) * 0.35))
  const y0 = height(x, z)
  const hx1 = height(x + r, z)
  const hx0 = height(x - r, z)
  const hz1 = height(x, z + r)
  const hz0 = height(x, z - r)
  const dx = (hx1 - hx0) / (2 * r)
  const dz = (hz1 - hz0) / (2 * r)
  const slope = Math.hypot(dx, dz)
  // Sink 0.10m on flat ground up to 0.25m on steeper slopes (plus extra on broad trees)
  const sink = Math.min(0.25, 0.105 + slope * 0.24 + Math.max(0, Math.min(0.06, (sx - 1.5) * 0.015)))
  const baseY = Math.min(y0, Math.min(hx1, hx0, hz1, hz0) + sink * 0.45) - sink

  // Subtle slope-aligned lean mixed with randomized 3-axis jitter
  const slopeTilt = sy > 2.8 ? 0.16 : 0.32
  _euler.set(pitch + dz * slopeTilt, yaw, roll - dx * slopeTilt, 'YXZ')
  _quat.setFromEuler(_euler)
  _pos.set(x, baseY, z)
  _scl.set(sx, sy + sink * 0.65, sz)
  matrix.compose(_pos, _quat, _scl)
  return y0
}

// The lower row is rooted vegetation (restios, coastal shrubs, blooming fynbos).
// The upper row contains dense terminal Milkwood/coastal tree canopy sprays.
function botanicalAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  const c = canvas.getContext('2d')!,
    rand = random(68051)
  c.lineCap = 'round'
  const paint = (r: number, g: number, b: number, l: number) => 'rgb(' + [r * l, g * l, b * l].join(',') + ')'
  function line(x: number, y: number, u: number, v: number, width: number, tone: string, bend = 0) {
    c.strokeStyle = tone
    c.lineWidth = width
    c.beginPath()
    c.moveTo(x, y)
    c.quadraticCurveTo((x + u) / 2 + bend, (y + v) / 2 - Math.abs(bend), u, v)
    c.stroke()
  }
  for (let tile = 0; tile < 8; tile++) {
    c.save()
    c.translate((tile % 4) * 512, tile < 4 ? 512 : 0)
    c.beginPath()
    c.rect(5, 5, 502, 502)
    c.clip()
    if (tile === 0) {
      // Tier 1: Tufted Western Cape restios / coastal sedges with dry golden-tan seed tips
      for (let i = 0; i < 860; i++) {
        const u = 2 * rand() - 1,
          x = 257 + u * 231,
          y = 505 - (0.38 + 0.6 * rand()) * (1 - 0.55 * u * u) * 483
        const end = y + u * u * 55
        const l = (0.53 + rand() * 0.6) * (0.68 + (0.32 * i) / 860)
        const dry = rand()
        c.strokeStyle = paint(162 + 85 * dry, 179 + 49 * dry, 88 + 66 * dry, l)
        c.lineWidth = 0.8 + rand() * 2.8
        c.beginPath()
        c.moveTo(250 + u * 65 + rand() * 20, 514)
        c.bezierCurveTo(256 + u * 97, 389, x - u * 55, y - 96 * u * u, x, end)
        c.stroke()
        if (rand() < 0.18) line(x, end, x + u * 5, end - 12 - rand() * 13, 2.6, paint(234, 208, 151, l))
      }
    } else {
      const tree = tile >= 4,
        bloom = tile === 2
      const tips: [number, number][] = []
      const branchCount = tree ? 21 : 15
      for (let b = 0; b < branchCount; b++) {
        const u = ((b + rand()) / branchCount) * 2 - 1
        const x = 252 + u * 198,
          y = 48 + u * u * 102 + rand() * 98
        const ax = 256 + u * (tree ? 27 : 54),
          ay = tree ? 421 + rand() * 58 : 517
        line(ax, ay, x, y, tree ? 3.2 : 4, '#5a503e', u * -24)
        for (let j = 0; j < (tree ? 12 : 19); j++) {
          const f = 0.09 + 0.91 * rand(),
            sign = rand() < 0.5 ? -1 : 1
          const sx = ax + (x - ax) * f - 48 * u * f * (1 - f),
            sy = ay + (y - ay) * f - 48 * Math.abs(u) * f * (1 - f)
          const ex = sx + sign * (18 + rand() * 61),
            ey = sy - 16 - rand() * 55
          line(sx, sy, ex, ey, 1.45, '#6f6043')
          const lum = (0.4 + rand() * 0.48) * (0.72 + 0.4 * f)
          const tint = rand()
          for (let k = 0; k < 18; k++) {
            const t = k / 17,
              a = sign * 0.73 + (k % 2 ? 1 : -1) * (0.44 + rand() * 0.79)
            const length = (tree ? 6.5 : 4.2) + rand() * (tile === 5 ? 14 : 9.5)
            const rad = length * (tile === 5 ? 0.26 : tile === 4 ? 0.52 : 0.36)
            const px = sx + (ex - sx) * t + Math.sin(a) * length * 0.8,
              py = sy + (ey - sy) * t - Math.cos(a) * length * 0.8
            const light = lum * (0.69 + 0.63 * rand() + 0.23 * t)
            c.fillStyle = paint(184 + 52 * tint, 218 + 25 * tint, 146 + 50 * tint, light)
            c.beginPath()
            c.ellipse(px, py, rad, length, a, 0, tau)
            c.fill()
            if (tree && k % 3 === 1)
              line(px, py, px + Math.sin(a) * length, py - Math.cos(a) * length, 0.85, paint(246, 250, 192, light))
          }
          if (bloom && f > 0.52 && rand() < 0.7) tips.push([ex, ey])
        }
      }
      for (const [x, y] of tips)
        for (let j = 0; j < 8; j++) {
          c.fillStyle = paint(255, 245, 214, 0.79 + 0.28 * rand())
          c.beginPath()
          c.arc(x + rand() * 15 - 7, y + rand() * 9 - 5, 1 + rand() * 2.1, 0, tau)
          c.fill()
        }
    }
    c.restore()
  }
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function barkMap() {
  const size = 256,
    data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = i + 4 * noise(i / 17, j / 48) + noise(i / 4, j / 9),
        k = (j * size + i) * 4
      const groove = Math.abs(noise(x * 0.33, j / 42))
      const l = 0.5 + 0.68 * groove + 0.22 * noise(i * 0.76, j * 0.61) + 0.17 * noise(x / 12, j / 23)
      data[k] = Math.min(255, 108 * l)
      data[k + 1] = Math.min(255, 95 * l)
      data[k + 2] = Math.min(255, 81 * l)
      data[k + 3] = 255
    }
  const tex = new T.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.colorSpace = T.SRGBColorSpace
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipMapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

// Height-scaled organic coastal wind sway injected into vertex shaders (roots stay locked at y <= 0).
const BOTANY_WIND_VERT = `
  #include <begin_vertex>
  {
    float hMask = max(0.0, position.y);
    float bend = hMask * hMask;
    #ifdef USE_INSTANCING
      vec2 wRoot = instanceMatrix[3].xz;
    #else
      vec2 wRoot = modelMatrix[3].xz;
    #endif
    float phase = dot(wRoot, vec2(0.085, 0.063)) + position.x * 1.4 + position.z * 1.1;
    float gust = 0.65 + 0.35 * sin(clockTime * 0.42 + dot(wRoot, vec2(0.014, 0.011)));
    float sway = (sin(clockTime * 1.55 + phase) * 0.042 + sin(clockTime * 3.25 + phase * 1.9) * 0.012) * gust;
    transformed.x += sway * bend;
    transformed.z += sway * 0.72 * bend;
  }
`

export function vegetationMaterials(standard: Palette['standard'], clockUniform?: { value: number }) {
  const map = botanicalAtlas(),
    bark = barkMap()
  const leaves = standard('botanical', { map, vertexColors: true, alphaTest: 0.34, side: T.DoubleSide, roughness: 0.91 })
  const base = leaves.onBeforeCompile
  leaves.onBeforeCompile = (shader, renderer) => {
    base.call(leaves, shader, renderer)
    shader.vertexShader =
      'uniform float clockTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', BOTANY_WIND_VERT)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_begin>',
        `
      #include <normal_fragment_begin>
      // Outward crown normals stay consistent regardless of card facing for soft sunlight wrap.
      normal *= faceDirection;
    `,
      )
      .replace(
        '#include <opaque_fragment>',
        `
      float transmission = pow(max(0., dot(normalize(worldP - cameraPosition), sunDir)), 3.);
      outgoingLight += diffuseColor.rgb * (vec3(.16, .19, .14) + vec3(.78, .54, .21) * transmission) * (1. - night * .88);
      #include <opaque_fragment>`,
      )
  }

  const timber = standard('bark', { map: bark, bumpMap: bark, bumpScale: 0.045, roughness: 0.96 })
  const baseBark = timber.onBeforeCompile
  timber.onBeforeCompile = (shader, renderer) => {
    baseBark.call(timber, shader, renderer)
    shader.vertexShader =
      'uniform float clockTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float hMask = max(0.0, position.y);
          #ifdef USE_INSTANCING
            vec2 wRoot = instanceMatrix[3].xz;
          #else
            vec2 wRoot = modelMatrix[3].xz;
          #endif
          float phase = dot(wRoot, vec2(0.085, 0.063));
          float gust = 0.65 + 0.35 * sin(clockTime * 0.42 + dot(wRoot, vec2(0.014, 0.011)));
          float sway = sin(clockTime * 1.55 + phase) * 0.022 * gust * hMask * hMask;
          transformed.x += sway;
          transformed.z += sway * 0.72;
        }`,
      )
  }

  const depth = new T.MeshDepthMaterial({
    map,
    alphaTest: 0.34,
    side: T.DoubleSide,
    depthPacking: T.RGBADepthPacking,
  })
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.clockTime = clockUniform ?? { value: 0 }
    shader.vertexShader =
      'uniform float clockTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', BOTANY_WIND_VERT)
  }
  return { leaves, timber, depth }
}

// Combine all stems, limbs and curved alpha-cutout sprays of each habit into indexed meshes.
class Surface {
  xyz: number[] = []
  normal: number[] = []
  uv: number[] = []
  rgb: number[] = []
  indices: number[] = []
  put(p: T.Vector3, n: T.Vector3, u: number, v: number, l = 1) {
    this.xyz.push(p.x, p.y, p.z)
    this.normal.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    this.rgb.push(l, l, l)
  }
  quad(i: number, w: number) {
    this.indices.push(i, i + 1, i + w, i + w, i + 1, i + w + 1)
  }
  geometry() {
    const g = new T.BufferGeometry()
    for (const [key, list, size] of [
      ['position', this.xyz, 3],
      ['normal', this.normal, 3],
      ['uv', this.uv, 2],
      ['color', this.rgb, 3],
    ] as const)
      g.setAttribute(key, new T.Float32BufferAttribute(list, size))
    g.setIndex(this.indices)
    return g
  }
  limb(path: T.Vector3[], radii: number[], sides: number) {
    let axis = new V(1, 0, 0),
      v = 0
    path.forEach((p, k) => {
      const dir = path[Math.min(k + 1, path.length - 1)]
        .clone()
        .sub(path[Math.max(k - 1, 0)])
        .normalize()
      const cross = new V().crossVectors(dir, axis).normalize()
      axis = new V().crossVectors(cross, dir)
      if (k) v += p.distanceTo(path[k - 1]) * 5
      for (let j = 0; j <= sides; j++) {
        const t = (j / sides) * tau
        const n = axis
          .clone()
          .multiplyScalar(Math.cos(t))
          .addScaledVector(cross, Math.sin(t))
        const pos = p.clone().addScaledVector(n, radii[k] * (1 + 0.1 * Math.sin(t * 3 + k * 0.7)))
        this.put(pos, n, j / sides, v)
        if (k && j) this.quad(this.xyz.length / 3 - sides - 3, sides + 1)
      }
    })
  }
  // Curved, crossed alpha-cutout botanical leaf card with outward-tilted crown normals.
  spray(root: T.Vector3, az: number, tilt: number, width: number, h: number, tile: number, res: number, light = 1) {
    const right = new V(Math.cos(az), 0, -Math.sin(az)),
      out = new V(Math.sin(az), 0, Math.cos(az))
    const tree = tile >= 4
    for (let j = 0; j <= res; j++)
      for (let i = 0; i <= res; i++) {
        const u = i / res - 0.5,
          t = j / res
        const p = root
          .clone()
          .addScaledVector(right, u * width)
          .addScaledVector(out, h * (Math.sin(tilt) * t + 0.34 * t * (1 - t) - 0.47 * u * u))
        p.y += h * (Math.cos(tilt) * t - 0.28 * u * u * (tree ? 1 : t))
        const n = out.clone().multiplyScalar(0.38).addScaledVector(right, u * 0.72)
        n.y = 0.45 + 0.65 * t
        if (tree) n.add(new V(p.x, p.y - 0.58, p.z).multiplyScalar(2.45))
        else n.add(new V(p.x * 0.9, p.y * 0.35 + 0.25, p.z * 0.9))
        const ao = tree ? 0.64 + 0.5 * t + 0.32 * Math.hypot(p.x, p.z) : 0.48 + 0.82 * t
        this.put(p, n.normalize(), ((tile % 4) + 0.5 + u * 0.985) / 4, (Math.floor(tile / 4) + 0.012 + t * 0.976) / 2, ao * light)
        if (i && j) this.quad(this.xyz.length / 3 - res - 3, res + 1)
      }
  }
}

// Crossed, slightly curved alpha-cutout groundcover / shrub card cluster (zero solid primitives).
export function brush(tile: number, far = false) {
  const cards = new Surface()
  const count = far ? 3 : tile === 0 ? 5 : 7
  for (let j = 0; j < count; j++) {
    const a = j * 2.4
    const tilt = far ? 0.32 : j === 0 ? 0.06 : 0.24 + (0.33 * (j % 3)) / 2
    cards.spray(new V(), a, tilt, 0.94, 1.11 - (j % 3) * 0.06, tile, far ? 1 : 2)
  }
  return cards.geometry()
}

// Broad, gnarled, low-spreading Western Cape Milkwood / coastal tree (4 distinct forms).
export function milkwood(form: number, far: boolean) {
  const rand = random(863 + form * 291),
    bark = new Surface(),
    crown = new Surface()
  const stems = [5, 4, 6, 5][form],
    spread = [1.14, 0.94, 1.08, 1.22][form]
  for (let i = 0; i < stems; i++) {
    const angle = (tau * (i + 0.41 * rand())) / stems
    const point = (r: number, y: number, a = angle) => new V(Math.sin(a) * r * spread + 0.085 * y * y, y, Math.cos(a) * r * spread)
    const root = point(0.03, -0.02)
    const elbow = point(0.068 + rand() * 0.072, 0.17 + rand() * 0.11, angle + 0.41)
    const fork = point(0.18 + rand() * 0.09, 0.39 + rand() * 0.12, angle - 0.2)
    const leader = point(0.29 + rand() * 0.1, 0.54 + rand() * 0.11)
    const stem = 0.025 + rand() * 0.017
    if (far) bark.limb([root, elbow, leader], [stem * 1.75, stem, 0.01], 3)
    else {
      bark.limb(
        [root, point(0.048, 0.092), elbow, elbow.clone().lerp(fork, 0.39).add(point(0.024, 0, angle - 1)), fork, leader],
        [stem * 1.75, stem * 1.18, stem, stem * 0.9, stem * 0.69, 0.011],
        7,
      )
      bark.limb([point(0.19, -0.03), point(0.092, 0.056), point(0.03, 0.144)], [0.013, 0.027, 0.032], 5)
    }
    for (let j = 0; j < 4; j++) {
      const a = angle + (j - 1.5) * 0.56
      const from = j === 0 ? elbow : j === 1 ? fork : leader
      const tip = point((j === 3 ? 0.12 : 0.33) + rand() * 0.11, (j === 3 ? 0.74 : 0.58) + rand() * 0.12, a)
      const mid = from.clone().lerp(tip, 0.53).add(point(0.048, -0.012, a + 0.87))
      if (!far) bark.limb([from, mid, tip], [j === 0 ? 0.019 : 0.014, 0.009, 0.003], 5)
      for (let k = 0; k < 5; k++) {
        const az = a + k * 2.4,
          lean = 0.18 + rand() * 1.24
        const offset = point(0.068 + rand() * 0.052, 0.056 + rand() * 0.1, az)
        const width = 0.27 + rand() * 0.16,
          h = 0.185 + rand() * 0.14
        if (!far) {
          const base = tip.clone().lerp(mid, 0.38)
          const twig = tip.clone().addScaledVector(offset, 0.63)
          bark.limb([base, tip, twig], [0.006, 0.004, 0.001], 3)
          crown.spray(tip.clone().addScaledVector(offset, -0.2), az, lean, width, h, (form % 3) + 4, 2, 0.78 + rand() * 0.38)
        } else {
          rand()
          if (k < 2) crown.spray(tip.clone().addScaledVector(offset, -0.52), az, 0.58 + k * 0.22, 0.72, 0.48, 7, 1)
        }
      }
    }
  }
  // Normalise broad coastal milkwood envelope (wider than tall, ~1.48 diameter per 1.0 height)
  for (const surface of [bark, crown])
    for (let k = 0; k < surface.xyz.length; k += 3) {
      const radius = Math.hypot(surface.xyz[k], surface.xyz[k + 2])
      const scale = Math.min(1, 0.76 / Math.max(0.001, radius))
      surface.xyz[k] *= scale
      surface.xyz[k + 2] *= scale
      surface.xyz[k + 1] *= 0.92
    }
  return { bark: bark.geometry(), crown: crown.geometry() }
}
