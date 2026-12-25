import { CatmullRomCurve3, Vector3 } from 'three'

// Map pixels are the tracing frame. The local tangent plane has east +X, south +Z.
export const scale = 4.8,
  extent = 512 * scale,
  N = 1024
export const X = (u: number) => (u - 464) * scale,
  Z = (v: number) => (v - 624) * scale
export const clamp = (a: number) => Math.max(0, Math.min(1, a))
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const rng = random(90210),
  table = Float32Array.from({ length: 65536 }, () => rng() * 2 - 1)
export function noise(x: number, z: number) {
  const a = Math.floor(x),
    b = Math.floor(z),
    i = (a + 256 * b) & 65535
  x -= a
  z -= b
  x = x * x * (3 - 2 * x)
  z = z * z * (3 - 2 * z)
  return mix(
    mix(table[i], table[(i + 1) & 65535], x),
    mix(table[(i + 256) & 65535], table[(i + 257) & 65535], x),
    z,
  )
}
export function curve(coords: number[]) {
  const p = []
  for (let i = 0; i < coords.length; i += 2) p.push(new Vector3(X(coords[i]), 0, Z(coords[i + 1])))
  return new CatmullRomCurve3(p)
}
export const coast = curve([
  192, 32, 222, 115, 184, 164, 229, 202, 219, 248, 256, 298, 266, 327, 306, 376, 369, 398, 399, 421, 413, 443,
  409, 477, 409, 509, 396, 541, 371, 563, 337, 574, 318, 584, 307, 572, 277, 573, 255, 565, 236, 593, 199,
  611, 157, 613, 99, 606, 61, 596, 29, 617, 22, 643, 43, 667, 76, 694, 103, 725, 140, 784, 159, 843, 151, 909,
  121, 963, 113, 1040, 163, 1116, 206, 1210,
])
