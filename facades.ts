import * as T from 'three'
import { random } from '../terrain/geography'
import finishShader from '../shaders/facade.glsl?raw'

type Finish = 'plaster' | 'roof' | 'timber' | 'stonewall' | 'siding' | 'facebrick' | 'tiles'
const finishes: Finish[] = ['plaster', 'roof', 'timber', 'stonewall', 'siding', 'facebrick', 'tiles']

// A tile covers two metres. The colour field and packed XY normal,
// occlusion and roughness are generated together from the same relief.
function tile(kind: Finish) {
  const n = 512,
    rand = random(572 + finishes.indexOf(kind))
  const relief = new Float32Array(n * n),
    pigment = new Uint8ClampedArray(n * n * 4)
  const normals = new Uint8ClampedArray(n * n * 4)
  const index = (x: number, y: number) => (x & 511) + ((y & 511) << 9)
  const lattice = Float32Array.from({ length: n * n }, () => rand() - 0.5)
  const noise = (x: number, y: number, f: number, g = f) => {
    const a = x * f,
      b = y * g,
      i = Math.floor(a),
      j = Math.floor(b),
      u = a - i,
      v = b - j
    const at = (i: number, j: number) => lattice[index(i & (f - 1), j & (g - 1))]
    return (
      (1 - v) * (at(i, j) * (1 - u) + at(i + 1, j) * u) + v * (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u)
    )
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = index(i, j),
        x = i / n,
        y = j / n,
        r = rand() - 0.5
      const patch = noise(x, y, 8),
        dust = noise(x, y, 64),
        fine = noise(x, y, 256)
      let h = 0.19 * r + 0.34 * fine + 0.09 * dust,
        tone = 0.912 + 0.057 * patch + 0.058 * dust + 0.048 * r,
        ao = 0.98,
        rough = 0.87 + 0.08 * r
      if (kind === 'roof') {
        const u = Math.abs(((x * 10) % 1) - 0.5),
          rib = 1 - T.MathUtils.smoothstep(u, 0.063, 0.171)
        h = 3.05 * rib + 0.024 * r + 0.21 * Math.cos(x * 60 * Math.PI)
        tone = 0.868 + 0.084 * rib + 0.111 * noise(x, y, 64, 4) + 0.055 * patch + 0.039 * r
        rough = 0.461 + 0.102 * patch + 0.065 * dust
        ao = 0.93 + 0.06 * rib
      }
      if (kind === 'timber' || kind === 'siding') {
        const board = Math.floor(y * 12),
          seam = Math.min((y * 12) % 1, 1 - ((y * 12) % 1))
        const ring = Math.sin(2 * Math.PI * (y * 98 + noise(x, y, 4, 16) + 0.44 * noise(x, y, 8, 32)))
        const grain = noise(x, y, 8, 256) + 0.35 * ring
        const gap = T.MathUtils.smoothstep(seam, 0.004, 0.057)
        h = 0.84 * gap + 0.11 * r + 0.17 * grain
        ao = 0.58 + 0.4 * gap
        tone = (0.83 + 0.18 * lattice[board] + 0.24 * grain + 0.1 * r) * (kind === 'siding' ? 1.07 : 1)
        rough = 0.82 + 0.113 * grain
      }
      if (kind === 'tiles') {
        const course = y * 6,
          u = x * 8 + 0.5 * (Math.floor(course) % 2)
        const roll = Math.cos(2 * Math.PI * u),
          lip = T.MathUtils.smoothstep(course % 1, 0, 0.067)
        const oxide = lattice[index(Math.floor(u) % 8, Math.floor(course))]
        h = 2.3 * (lip - (course % 1)) + 1.54 * roll + 0.13 * r
        tone = 0.9 + 0.14 * oxide + 0.06 * patch + 0.055 * r
        ao = 0.69 + 0.23 * lip + 0.069 * roll
        rough = 0.82 + 0.08 * dust
      }
      if (kind === 'facebrick') {
        const course = y * 24,
          joint = x * 9 + 0.5 * (Math.floor(course) % 2)
        const edge = Math.min((0.5 - Math.abs((joint % 1) - 0.5)) * 2.67, 0.5 - Math.abs((course % 1) - 0.5))
        const body = T.MathUtils.smoothstep(edge, 0.027, 0.098)
        const kiln = lattice[index(Math.floor(joint) % 9, Math.floor(course))]
        h = body * 1.08 + 0.17 * r + 0.09 * fine
        tone = 0.88 + body * (0.22 * kiln - 0.07) + 0.11 * r + 0.06 * patch
        ao = 0.61 + 0.37 * body
        rough = 0.84 + 0.06 * body + 0.05 * r
      }
      if (kind === 'stonewall') {
        const a = y * 10 + patch * 0.28 + dust * 0.09,
          b = x * 4 + Math.floor(a) * 0.5 + noise(x, y, 8, 16) * 0.33 + dust * 0.07
        const edge = Math.min((0.5 - Math.abs((a % 1) - 0.5)) * 0.48, 0.5 - Math.abs(((b + 8) % 1) - 0.5))
        const block = lattice[index(Math.floor(b) & 3, (Math.floor(a) + 10) % 10)]
        const bed = T.MathUtils.smoothstep(edge, 0.005, 0.049)
        h = bed * (1.3 + block) + 0.51 * dust + 0.22 * r + 0.22 * fine
        tone = (0.79 + 0.38 * block + 0.31 * dust + 0.14 * r + 0.23 * patch) * (0.42 + 0.58 * bed)
        ao = 0.38 + 0.59 * bed
        rough = 0.88 + 0.065 * dust
      }
      relief[k] = h
      pigment.set([tone * 255, tone * 255, tone * 255, 255], k * 4)
      normals[k * 4 + 2] = ao * 255
      normals[k * 4 + 3] = rough * 255
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = 4 * index(x, y)
      normals[k] = 128 + 77 * (relief[index(x - 1, y)] - relief[index(x + 1, y)])
      normals[k + 1] = 128 + 77 * (relief[index(x, y - 1)] - relief[index(x, y + 1)])
    }
  function map(data: Uint8ClampedArray) {
    const tex = new T.DataTexture(new Uint8Array(data.buffer), n, n)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.generateMipmaps = true
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.anisotropy = 4
    tex.needsUpdate = true
    return { value: tex }
  }
  return { finishColor: map(pigment), finishDetail: map(normals) }
}
const library = new Map<string, ReturnType<typeof tile>>()
export function applyFinish(kind: string, shader: T.WebGLProgramParametersWithUniforms) {
  if (!finishes.includes(kind as Finish)) return
  if (!library.has(kind)) library.set(kind, tile(kind as Finish))
  Object.assign(shader.uniforms, library.get(kind))
  shader.vertexShader =
    (kind === 'plaster' ? '#define WALL_BASE\n' : '') +
    'varying vec3 finishP; varying vec3 finishN;\n' +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `
 #include <project_vertex>
 #ifdef USE_INSTANCING
   finishP=position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
   finishN=normal;
   #ifdef WALL_BASE
     finishP.y+=.5*length(instanceMatrix[1].xyz);
   #endif
 #else
   finishP=vec3(uv,0.);
   finishN=vec3(0.,0.,1.);
 #endif`,
    )
  shader.fragmentShader =
    '#define SURFACE_' +
    kind +
    '\n' +
    finishShader +
    shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n Finish f=coat(worldP); diffuseColor.rgb*=f.paint;',
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor=f.rough;',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor=f.metal;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n normal=relief(normal,-vViewPosition,f.uv,f.slope);',
      )
      .replace(
        '#include <aomap_fragment>',
        '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=f.ao; reflectedLight.indirectSpecular*=f.ao;',
      )
}
