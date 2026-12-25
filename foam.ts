import * as T from 'three'
import { random } from '../terrain/geography'

// Independent slope samples for distant water. Unlike the cloud texture this
// has no large repeating features when the short ripples mip away.
export function windField() {
  const rng = random(9718)
  const bytes = Uint8Array.from({ length: 512 * 512 * 2 }, () => 256 * rng())
  const field = new T.DataTexture(bytes, 512, 512, T.RGFormat)
  field.wrapS = field.wrapT = T.RepeatWrapping
  field.generateMipmaps = true
  field.minFilter = T.LinearMipmapLinearFilter
  field.magFilter = T.LinearFilter
  field.needsUpdate = true
  return field
}

// Seamless lookup for Voronoi F2-F1, capillary wave slopes and bubble centres.
// Precompute once so individual foam layers need only one filtered sample each.
export function surfMap() {
  const n = 512,
    cells = 32,
    rng = random(615)
  const points = Float32Array.from({ length: 2 * cells * cells }, () => 0.06 + 0.88 * rng())
  const field = new Uint8ClampedArray(4 * n * n)
  const wind = Array.from({ length: 18 }, () => [
    Math.round(3 + rng() * 46),
    Math.round(rng() * 30 - 13),
    rng() * 6.28,
  ])
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i * cells) / n,
        y = (j * cells) / n
      let f = 5,
        g = 5
      for (let v = Math.floor(y) - 1; v <= Math.floor(y) + 1; v++)
        for (let u = Math.floor(x) - 1; u <= Math.floor(x) + 1; u++) {
          const k = 2 * ((v & 31) * cells + (u & 31))
          const r = (u + points[k] - x) ** 2 + (v + points[k + 1] - y) ** 2
          g = Math.min(g, Math.max(f, r))
          f = Math.min(f, r)
        }
      let dx = 0,
        dy = 0
      for (const [a, b, t] of wind) {
        const slope = Math.cos(((i * a + j * b) * Math.PI * 2) / n + t)
        dx += a * slope
        dy += b * slope
      }
      const k = 4 * (j * n + i)
      field[k] = (Math.sqrt(g) - Math.sqrt(f)) * 340
      field[k + 1] = 128 + dx * 0.52
      field[k + 2] = 128 + dy * 0.85
      field[k + 3] = Math.sqrt(f) * 310
    }
  const map = new T.DataTexture(new Uint8Array(field.buffer), n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

// Convert the stone photograph's fine relief to a tangent-space normal and
// cavity atlas. Match TextureLoader's vertical orientation in the data rows.
export function reliefMap(source: T.Texture) {
  const n = 1024,
    c = document.createElement('canvas')
  c.width = c.height = n
  const ctx = c.getContext('2d')!
  ctx.translate(0, n)
  ctx.scale(1, -1)
  ctx.drawImage(source.image as HTMLImageElement, 0, 0, n, n)
  const data = ctx.getImageData(0, 0, n, n).data
  const map = new Uint8ClampedArray(data.length)
  const h = (x: number, y: number) => data[((y & 1023) * n + (x & 1023)) * 4 + 1]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = 4 * (j * n + i)
      const l = h(i - 5, j),
        r = h(i + 5, j),
        t = h(i, j - 5),
        b = h(i, j + 5)
      map[k] = 128 + (l - r) * 2.65
      map[k + 1] = 128 + (t - b) * 2.65
      map[k + 2] = 245 - Math.max(0, (l + r + t + b) * 0.25 - h(i, j)) * 3
      map[k + 3] = h(i, j)
    }
  const tex = new T.DataTexture(new Uint8Array(map.buffer), n, n)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}
