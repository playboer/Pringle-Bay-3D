import * as T from 'three'
import { noise, random } from './geography'
import { height } from './land'
import type { Palette } from '../materials/world'

// High-water deposits along the main crescent, below the dunes. Each sample
// follows the final DEM triangles, including both edges of the curled kelp.
export function strandline(scene: T.Scene, maps: Palette) {
  const rng = random(3471)
  const stones: T.Matrix4[] = [], colours: T.Color[] = []
  const vertices: number[] = [], indices: number[] = [], tints: number[] = []
  const slate = [0x776657, 0x948579, 0x544a41, 0x544e4a, 0xb5a28a, 0xe7ddca]
  function frond(x: number, z: number, angle: number) {
    const tint = new T.Color(rng() < 0.45 ? 0x574628 : 0x483322).multiplyScalar(.6 + rng())
    const length = .08 + rng() * .32, curl = rng() * 3 - 1.5
    const width = .004 + rng() * .016
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, bend = Math.sin(t * Math.PI)
      angle += curl / 8 + .28 * Math.sin(9 * t)
      const dx = Math.cos(angle), dz = Math.sin(angle)
      const k = vertices.length / 3
      for (const side of [-1, 1]) {
        const w = side * width * (.15 + .85 * bend)
        const u = x - w * dz, v = z + w * dx
        const fold = .011 * bend * (1 + side * Math.sin(t * 10))
        vertices.push(u, height(u, v) + .002 + fold, v)
        tints.push(tint.r, tint.g, tint.b)
      }
      if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1)
      x += dx * length / 8
      z += dz * length / 8
    }
  }
  for (let j = -521; j < -217; j += 1.55) {
    for (let i = -351; i < 36; i += 1.55) {
      const x = i + rng() * 1.55, z = j + rng() * 1.55
      const high = 1.04 + .18 * noise(x * .083, z * .083)
      if (Math.abs(height(x, z) - high) > .17 || rng() > .58 + .52 * noise(x * .19, z * .19)) continue
      const count = 2 + Math.floor(rng() * 8)
      for (let n = 0; n < count; n++) {
        const u = x + rng() * 1.5 - .75, v = z + rng() * 1.5 - .75
        const radius = .012 + .052 * rng() ** 3
        const matrix = new T.Matrix4().makeRotationY(6.28 * rng())
        matrix.scale(new T.Vector3(radius, radius * (.32 + .41 * rng()), radius * (.45 + .44 * rng())))
        stones.push(matrix.setPosition(u, height(u, v) - radius * .09, v))
        colours.push(new T.Color(slate[Math.floor(slate.length * rng())]))
      }
      if (rng() < .43) {
        const angle = 6.28 * rng(), blades = 1 + Math.floor(rng() * 5)
        for (let n = 0; n < blades; n++) frond(x, z, angle + 1.9 * rng())
      }
    }
  }
  const chips = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1), maps.standard('pebble', { roughness: .83 }), stones.length,
  )
  stones.forEach((matrix, i) => {
    chips.setMatrixAt(i, matrix)
    chips.setColorAt(i, colours[i])
  })
  chips.name = 'High-tide pebbles'
  const ribbons = new T.BufferGeometry()
  ribbons.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  ribbons.setAttribute('color', new T.Float32BufferAttribute(tints, 3))
  ribbons.setIndex(indices)
  ribbons.computeVertexNormals()
  const kelp = new T.Mesh(ribbons, maps.standard('kelp', {
    roughness: .72, side: T.DoubleSide, vertexColors: true,
  }))
  kelp.name = 'Stranded kelp'
  chips.receiveShadow = kelp.receiveShadow = true
  chips.castShadow = kelp.castShadow = true
  scene.add(chips, kelp)
}
