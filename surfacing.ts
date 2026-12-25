import * as T from 'three'
import type { Palette } from '../materials/world'
import { height } from '../terrain/land'
import { centrePoint } from '../terrain/centre'

// One terrain-draped mesh per surface. All coordinates use the commercial centre frame.
export function surfacing(scene: T.Scene, standard: Palette['standard']) {
  const origin = centrePoint(0, 0)
  const layers = new Map<string, { p: number[]; c: number[]; uv: number[]; idx: number[] }>()
  const tone = new T.Color()
  function pad(
    x: number,
    z: number,
    yaw: number,
    w: number,
    d: number,
    color: number,
    kind = 'paver',
    offset = 0.104,
  ) {
    let l = layers.get(kind)
    if (!l) {
      l = { p: [], c: [], uv: [], idx: [] }
      layers.set(kind, l)
    }
    const { p, c, uv, idx } = l
    const nx = Math.ceil(w * 1.8),
      nz = Math.ceil(d * 1.8)
    tone.setHex(color)
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const a = w * (i / nx - 0.5),
          b = d * (j / nz - 0.5)
        const px = origin.x + x + a * Math.cos(yaw) + b * Math.sin(yaw),
          pz = origin.z + z + b * Math.cos(yaw) - a * Math.sin(yaw)
        const k = p.length / 3
        p.push(px, height(px, pz) + offset, pz)
        c.push(tone.r, tone.g, tone.b)
        uv.push(i / nx, j / nz)
        if (i < nx && j < nz) idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2)
      }
  }
  function line(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number,
    color: number,
    kind = 'verge',
    elevation = 0.069,
  ) {
    pad(
      (ax + bx) / 2,
      (az + bz) / 2,
      Math.atan2(bx - ax, bz - az),
      width,
      Math.hypot(bx - ax, bz - az),
      color,
      kind,
      elevation,
    )
  }
  function finish() {
    for (const [kind, l] of layers) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(l.p, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(l.c, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(l.uv, 2))
      g.setIndex(l.idx)
      g.computeVertexNormals()
      const mat = standard(kind, {
        vertexColors: true,
        roughness: 0.91,
        transparent: kind === 'verge' || kind === 'sandlot',
      })
      const mesh = new T.Mesh(g, mat)
      mesh.name = 'Village ' + kind
      mesh.receiveShadow = true
      scene.add(mesh)
    }
  }
  return { pad, line, finish }
}
