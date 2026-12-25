import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { height } from './land'
import { noise } from './geography'

function slab(seed: number) {
  const g = new T.IcosahedronGeometry(1, 3)
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  const mesh = mergeVertices(g)
  g.dispose()
  const p = mesh.attributes.position
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k),
      y = p.getY(k),
      z = p.getZ(k)
    const bed = y + 0.22 * x - 0.14 * z
    const chip = noise(4 * x + seed + bed * 2, 4 * z - bed * 3)
    const fracture = Math.abs(noise(x * 3.1 + seed, z * 2.7 + bed * 0.8))
    const f = Math.min(
      1.06 - 0.19 * fracture + 0.08 * chip,
      0.85 / (0.01 + Math.abs(z + 0.23 * x)),
      0.91 / (0.01 + Math.abs(x - 0.21 * y)),
    )
    const top = Math.min(y * f, 0.57 + 0.19 * x - 0.11 * z + 0.13 * chip)
    p.setXYZ(k, x * f + 0.17 * y, top + 0.064 * Math.sin(17 * bed) + 0.07 * chip, z * f)
  }
  mesh.computeVertexNormals()
  mesh.setAttribute('mountain', new T.BufferAttribute(new Float32Array(p.count).fill(1), 1))
  mesh.setAttribute('horizon', new T.BufferAttribute(new Float32Array(p.count), 1))
  return mesh
}

// The original scatterer also instanced coarse orange primitives on the
// mountain. Reuse their seed locations, leaving all low coastal groups alone.
export function fitOutcrops(scene: T.Scene, material: T.Material) {
  const slabs = [slab(0), slab(7), slab(19)]
  let n = 0
  for (const mesh of scene.children) {
    if (!(mesh instanceof T.InstancedMesh) || mesh.material.name !== 'Upland rock') continue
    const m = mesh.instanceMatrix.array
    let mountain = true
    for (let i = 0; i < mesh.count; i++) if (m[16 * i + 13] < 78) mountain = false
    if (!mountain) continue
    mesh.geometry = slabs[n++ % slabs.length]
    mesh.material = material
    mesh.instanceColor = null
    for (let i = 0; i < mesh.count; i++) {
      const k = i * 16,
        x = m[k + 12],
        z = m[k + 14]
      const radius = Math.hypot(m[k], m[k + 1], m[k + 2])
      const gradient =
        Math.hypot(height(x + 2, z) - height(x - 2, z), height(x, z + 2) - height(x, z - 2)) * 0.25
      m[k + 13] = height(x, z) - radius * (0.19 + Math.min(0.9, gradient * 0.58))
    }
    mesh.computeBoundingSphere()
  }
}
