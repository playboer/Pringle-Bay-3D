import * as T from 'three'
import { random } from '../terrain/geography'

// One seamless aggregate field at two physical scales. The atlas stores
// tangent normal XY, cavity occlusion and perceptual roughness in RGBA.
export function aggregateMap() {
  const n = 1024,
    rand = random(5731)
  const index = (x: number, y: number) => (x & 1023) + ((y & 1023) << 10)
  const h = Float32Array.from({ length: n * n }, () => rand() * 0.16)
  const packed = new Uint8ClampedArray(4 * n * n)
  for (let k = 0; k < 56000; k++) {
    const cx = rand() * n,
      cy = rand() * n,
      r = 1 + Math.pow(rand(), 3) * 6.8
    const angle = rand() * Math.PI,
      c = Math.cos(angle),
      s = Math.sin(angle)
    const aspect = 1 + rand() * 0.86,
      peak = r * (0.14 + rand() * 0.27)
    for (let j = Math.floor(cy - r); j <= cy + r; j++)
      for (let i = Math.floor(cx - r); i <= cx + r; i++) {
        const x = i - cx,
          y = j - cy
        const d = ((x * c + y * s) ** 2 + ((y * c - x * s) * aspect) ** 2) / (r * r)
        const id = index(i, j)
        if (d < 1) h[id] = Math.max(h[id], peak * Math.sqrt(1 - d) + rand() * 0.1)
      }
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const id = index(i, j),
        k = id * 4
      const l = h[index(i - 1, j)],
        r = h[index(i + 1, j)],
        t = h[index(i, j - 1)],
        b = h[index(i, j + 1)]
      const dx = (l - r) * 0.62,
        dz = (t - b) * 0.62,
        inv = 1 / Math.hypot(dx, dz, 1)
      packed[k] = 128 + 127 * dx * inv
      packed[k + 1] = 128 + 127 * dz * inv
      packed[k + 2] = 249 - 105 * Math.max(0, (l + r + t + b) * 0.25 - h[id]) - (h[id] < 0.15 ? 34 : 0)
      packed[k + 3] = 235 - 27 * h[id] + (rand() - 0.5) * 32
    }
  const map = new T.DataTexture(new Uint8Array(packed.buffer), n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}
