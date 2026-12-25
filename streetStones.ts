import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Palette } from '../materials/world'
import { bounds, height } from '../terrain/land'
import type { Tags } from '../terrain/geoProjection'
import type { RoadSegment } from './OsmRoads'
import { random } from '../terrain/geography'

// Display names checked against the Google Maps road layer. The road
// renderer still uses the original OSM tags for geometry and surfacing.
// Google does not resolve the Henry and Duiker stubs individually. Keep
// their OSM names, also listed in the local street records (see README).
const names: Record<string, string> = {
  'Threeways Road': 'Threes Road',
  'Crescent Road': 'Crescent Street',
  'Park Road': 'Park Street',
  'Bell Road North': 'Bell Road',
  'Valarie Road': 'Valerie Road',
  'Casper Road': 'Caspar Road',
  'Denise Street': 'Denise Road',
  'Erika Close': 'Erica Close',
  'Ernst Road': 'Ernest Way',
  'Hilda Crescent': 'Hilda Circle',
  'Janet Way': 'Janet Road',
  Irma: 'Irma Road',
  'Bassia Road': 'Bassia',
}
const byWay: Record<string, string> = {
  'way/43165841': 'Paul Road',
  'way/261772481': 'Porter Drive',
  'way/321340215': 'Porter Drive',
  'way/129857709': 'Hangklip Road',
  'way/268565427': 'Caesar Road',
  'way/244609437': 'Hangklip Road',
}
export function streetName(t: Tags) {
  return byWay[t['@id']] ?? names[t.name] ?? t.name ?? ''
}
function street(t: Tags) {
  return streetName(t)
}
function inscription(name: string) {
  if (name === 'Clarence Drive') return 'R44'
  return name.replace(/ (Road|Street|Avenue|Close|Way|Circle|Drive)\b/, '').toUpperCase()
}
type Arm = { dir: T.Vector2; half: number; name: string }
type Junction = { point: T.Vector2; arms: Arm[] }
type Stone = {
  x: number
  z: number
  cx: number
  cz: number
  axis: T.Vector2
  length: number
  street: string
  junction: string
  label: string
}
function junctions(roads: RoadSegment[]) {
  const nodes = new Map<string, Junction>()
  for (const { a, b, tags, half } of roads) {
    if (
      !['primary', 'secondary', 'tertiary', 'trunk', 'unclassified', 'residential', 'living_street'].includes(
        tags.highway,
      )
    )
      continue
    for (const [p, q] of [
      [a, b],
      [b, a],
    ]) {
      if (p.x < bounds.west || p.x > bounds.east || p.y < bounds.north || p.y > bounds.south) continue
      const id = p.x.toFixed(3) + ',' + p.y.toFixed(3)
      let j = nodes.get(id)
      if (!j) nodes.set(id, (j = { point: p, arms: [] }))
      j.arms.push({ dir: q.clone().sub(p).normalize(), half, name: street(tags) })
    }
  }
  // Include T-junctions, multi-way forks and corners where the name changes.
  // Ordinary bends and OSM way splits have no change of name or direction count.
  return [...nodes.values()].filter(
    ({ arms }) => arms.some((a) => a.name) && (arms.length > 2 || new Set(arms.map((a) => a.name)).size > 1),
  )
}

// Score alternate shoulders without moving a single existing shrub or post.
function obstacles(scene: T.Scene) {
  const grid = new Map<number, { x: number; z: number; r: number }[]>()
  const key = (a: number, b: number) => a + 4096 * b
  function add(x: number, z: number, r: number) {
    const id = key(Math.floor(x / 4), Math.floor(z / 4))
    let bucket = grid.get(id)
    if (!bucket) grid.set(id, (bucket = []))
    bucket.push({ x, z, r })
  }
  for (const m of scene.children) {
    if (!(m instanceof T.InstancedMesh)) continue
    const plants = m.name === 'Fynbos'
    if (
      !plants &&
      m.name !== 'Village parking' &&
      m.geometry.name !== 'Plot support' &&
      m.geometry.type !== 'BoxGeometry'
    )
      continue
    const a = m.instanceMatrix.array
    for (let i = 0; i < 16 * m.count; i += 16) {
      const w = Math.hypot(a[i], a[i + 1], a[i + 2])
      if (plants && w < 0.4) continue
      const x = a[i + 12],
        z = a[i + 14]
      if (!plants && a[i + 13] - Math.abs(a[i + 5]) * 0.5 > height(x, z) + 0.72) continue
      add(x, z, plants ? Math.min(2, w * 0.39) : Math.min(3, 0.52 * Math.max(w, Math.abs(a[i + 10])) + 0.18))
    }
  }
  return (p: T.Vector2) => {
    const result = []
    for (let j = Math.floor(p.y / 4) - 5; j <= Math.floor(p.y / 4) + 5; j++)
      for (let i = Math.floor(p.x / 4) - 5; i <= Math.floor(p.x / 4) + 5; i++) {
        const bucket = grid.get(key(i, j))
        if (bucket) result.push(...bucket)
      }
    return result
  }
}
function layout(scene: T.Scene, roads: RoadSegment[]) {
  const hits = obstacles(scene)
  const stones: Stone[] = []
  const crossings = junctions(roads)
  for (const { point, arms } of crossings) {
    const streets = [...new Set(arms.map((a) => a.name).filter(Boolean))]
    const junction = streets.join(' / ')
    const near = hits(point)
    const segments = roads.filter(
      ({ a, b }) =>
        point.x >= Math.min(a.x, b.x) - 28 &&
        point.x <= Math.max(a.x, b.x) + 28 &&
        point.y >= Math.min(a.y, b.y) - 28 &&
        point.y <= Math.max(a.y, b.y) + 28,
    )
    // Centre-line distance to every nearby road, including access lanes.
    function gap(x: number, z: number) {
      let d = Infinity
      for (const { a, b, half } of segments) {
        const dx = b.x - a.x,
          dz = b.y - a.y
        const t = T.MathUtils.clamp(((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz), 0, 1)
        d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.y - t * dz) - half)
      }
      return d
    }
    for (const name of streets) {
      const label = inscription(name)
      const length = Math.max(1.28, 0.45 + label.length * 0.141)
      let best: Stone | undefined,
        score = Infinity
      for (const { dir, half, name: road } of arms) {
        if (road !== name) continue
        for (const side of [-1, 1])
          for (const margin of [0.85, 1.21, 1.69, 2.24, 3.1]) {
            for (let along = 1.4; along < 19; along += 0.58) {
              const x = point.x + dir.x * along - dir.y * side * (half + margin)
              const z = point.y + dir.y * along + dir.x * side * (half + margin)
              let cost = Math.abs(along - 5.1) * 0.8 + margin
              if (cost >= score || Math.abs(x) > bounds.east - 1 || Math.abs(z) > bounds.south - 1) continue
              const dx = dir.x * length * 0.5,
                dz = dir.y * length * 0.5
              if (Math.min(gap(x, z), gap(x + dx, z + dz), gap(x - dx, z - dz)) < 0.64) continue
              if (stones.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 2.3 ** 2)) continue
              cost += Math.abs(height(x + dx, z + dz) - height(x - dx, z - dz)) * 4
              for (const o of near) {
                const u = o.x - x,
                  v = o.z - z
                if (Math.abs(u) > 4 || Math.abs(v) > 4) continue
                const alongGap = Math.max(0, Math.abs(u * dir.x + v * dir.y) - length * 0.5)
                const across = (v * dir.x - u * dir.y) * side
                const clearance = Math.hypot(alongGap, across) - o.r
                if (clearance < 0.31) cost += (0.31 - clearance) * (across < 0 ? 16 : 8)
              }
              if (cost < score) {
                score = cost
                best = { x, z, cx: point.x, cz: point.y, axis: dir, length, street: name, junction, label }
              }
            }
          }
      }
      if (best) stones.push(best)
      else console.warn('No verge for ' + name + ' at ' + junction)
    }
  }
  console.info(
    stones.length,
    'street stones at',
    crossings.length,
    'junctions for',
    new Set(stones.map((s) => s.street)).size,
    'streets',
  )
  return stones
}

// A single mipmapped stencil atlas. Paint both long faces in the material,
// with the reverse face unmirrored, so no decal can detach or z-fight.
function lettering(labels: string[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 128 * Math.ceil(labels.length / 4)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.font = 'bold 93px Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'white'
  for (const [i, label] of labels.entries()) {
    ctx.save()
    ctx.translate(512 * (i % 4) + 256, 128 * Math.floor(i / 4) + 66)
    ctx.scale(Math.min(0.86, 441 / ctx.measureText(label).width), 1)
    ctx.fillText(label, 0, 0)
    ctx.restore()
  }
  const tex = new T.CanvasTexture(canvas)
  tex.anisotropy = 8
  return tex
}

// The terrain's large shadow map can't resolve the contact line beneath
// a 31 cm wide block. Drape a small soft shadow over each actual verge.
function contactShadows(scene: T.Scene, stones: Stone[]) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  for (const { x, z, axis, length } of stones) {
    const start = positions.length / 3
    for (let j = 0; j <= 4; j++)
      for (let i = 0; i <= 8; i++) {
        const s = (i / 8 - 0.5) * (length + 0.68),
          t = (j / 4 - 0.5) * 0.97
        const px = x + axis.x * s - axis.y * t,
          pz = z + axis.y * s + axis.x * t
        positions.push(px, height(px, pz) + 0.012, pz)
        uv.push(s / (length * 0.5), t / 0.1575)
        if (i && j) {
          const k = start + j * 9 + i
          indices.push(k - 10, k - 1, k - 9, k - 1, k, k - 9)
        }
      }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 offset;
      void main(){offset=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 offset;
      void main(){
        vec2 dist=max(abs(offset)-vec2(.94,.87),0.)*vec2(.75,.158);
        gl_FragColor=vec4(.008,.006,.004,.68*exp(-length(dist)*13.));
      }`,
  })
  const mesh = new T.Mesh(geo, mat)
  mesh.name = 'Street stone contact shadows'
  scene.add(mesh)
}

export function streetStones(
  scene: T.Scene,
  standard: Palette['standard'],
  roads: RoadSegment[],
  shade: (x: number, z: number, w: number, d: number, theta: number, opacity: number) => void,
) {
  const stones = layout(scene, roads)
  if (!stones.length) return
  const labels = [...new Set(stones.map((s) => s.label))]
  const paint = lettering(labels)
  const geo = new RoundedBoxGeometry(1.5, 0.65, 0.315, 2, 0.043)
  const slots = new Float32Array(stones.length)
  geo.setAttribute('slot', new T.InstancedBufferAttribute(slots, 1))
  const mat = standard('streetStone', { roughness: 0.9 })
  const compile = mat.onBeforeCompile
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer)
    shader.uniforms.paint = { value: paint }
    shader.vertexShader =
      'attribute float slot; varying vec4 stoneCoord;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nstoneCoord=vec4(position,slot);',
      )
    shader.fragmentShader =
      'uniform sampler2D paint; varying vec4 stoneCoord;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
      vec3 p=stoneCoord.xyz;
      float slotID=stoneCoord.w;
      vec2 tile=vec2(mod(floor(slotID+.5),4.),floor((slotID+.5)/4.));
      vec2 face=vec2(p.x*sign(p.z)/1.47,(.105-p.y)/.331)+.5;
      vec2 st=(tile+clamp(face,.015,.985))*vec2(512.,128.)/vec2(textureSize(paint,0));
      float ink=texture2D(paint,vec2(st.x,1.-st.y)).r*step(.155,abs(p.z));
      vec2 uv=vec2(worldP.x+worldP.z*.67,worldP.y+worldP.z*.33);
      vec3 flecks=texture2D(weather,uv*1.23).rgb;
      float speckle=cloud(uv*4.83);
      float wear=cloud(uv*.13);
      float stain=1.-smoothstep(-.215,.055,p.y+.09*(wear-.5)+.044*(flecks.r-.5));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.39,.29,.18),stain);
      diffuseColor.rgb*=.69+.23*wear+.22*flecks.g+.2*speckle;
      diffuseColor.rgb*=1.-.51*smoothstep(.71,.9,speckle+.23*(flecks.b-.5));
      diffuseColor.rgb*=.61+.39*smoothstep(-.135,.003,p.y);
      ink*=1.-.82*smoothstep(.77,.91,flecks.g);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.016,.012,.009),ink);
      `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      #include <normal_fragment_maps>
      normal=normalize(normal+mat3(viewMatrix)*(flecks-.5)*.29);`,
        )
  }
  const mesh = new T.InstancedMesh(geo, mat, stones.length)
  const rng = random(1941),
    matrix = new T.Matrix4(),
    tone = new T.Color()
  mesh.name = 'Street name stones'
  mesh.userData.stones = stones
  stones.forEach(({ x, z, axis, length, label }, i) => {
    slots[i] = labels.indexOf(label)
    const dx = axis.x * length * 0.5,
      dz = axis.y * length * 0.5
    const a = height(x - dx, z - dz),
      b = height(x + dx, z + dz)
    const yaw = Math.atan2(-axis.y, axis.x)
    matrix.makeRotationY(yaw).multiply(new T.Matrix4().makeRotationZ(Math.atan2(b - a, length)))
    matrix.scale(new T.Vector3(length / 1.5, 1, 1))
    matrix.setPosition(x, (a + b) * 0.5 + 0.112, z)
    mesh.setMatrixAt(i, matrix)
    mesh.setColorAt(i, tone.setHex(0xffda61).multiplyScalar(0.89 + 0.11 * rng()))
    shade(x, z, length * 0.83, 0.53, yaw, 0.86)
  })
  mesh.castShadow = mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  scene.add(mesh)
  contactShadows(scene, stones)
}
