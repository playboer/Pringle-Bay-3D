import * as T from 'three'
import { smooth } from '../terrain/geography'

// Derive a separate linear-light sandstone atlas. Keep the coastal stone
// texture, its colour management, filtering and relief atlas untouched.
export function cliffMaps(stone: T.Texture, anisotropy: number) {
  const n = 1024,
    canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!
  ctx.translate(0, n)
  ctx.scale(1, -1)
  ctx.drawImage(stone.image as HTMLImageElement, 0, 0, n, n)
  const src = ctx.getImageData(0, 0, n, n).data
  const color = new Uint8ClampedArray(src.length),
    relief = new Uint8ClampedArray(src.length)
  const h = (x: number, y: number) => src[4 * ((y & 1023) * n + (x & 1023)) + 1] / 255
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = 4 * (y * n + x)
      const v = h(x, y)
      const mean = (h(x - 12, y) + h(x + 12, y) + h(x, y - 12) + h(x, y + 12)) * 0.25
      const cavity = smooth(0.015, 0.24, mean - v)
      const grit = smooth(0.11, 0.8, v + 0.48 * (v - mean))
      const oxide = smooth(0.012, 0.117, src[k] / 255 - v)
      const luma = 14 + 65 * grit
      color[k] = luma * (0.94 + 0.24 * oxide)
      color[k + 1] = luma * (0.99 - 0.06 * oxide)
      color[k + 2] = luma * (1.06 - 0.31 * oxide)
      color[k + 3] = 255 * (1 - 0.69 * cavity)
      const gradient = (dx: number, dy: number) =>
        128 +
        225 * (h(x - dx, y - dy) - h(x + dx, y + dy)) +
        126 * (h(x - 5 * dx, y - 5 * dy) - h(x + 5 * dx, y + 5 * dy))
      relief[k] = gradient(1, 0)
      relief[k + 1] = gradient(0, 1)
      relief[k + 2] = 255 * (0.95 - 0.13 * grit)
      relief[k + 3] = 255 * grit
    }
  function map(data: Uint8ClampedArray) {
    const t = new T.DataTexture(new Uint8Array(data.buffer), n, n)
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = anisotropy
    t.generateMipmaps = true
    t.magFilter = T.LinearFilter
    t.minFilter = T.LinearMipmapLinearFilter
    t.needsUpdate = true
    return { value: t }
  }
  return { cliffAlbedo: map(color), cliffRelief: map(relief) }
}
