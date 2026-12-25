import * as T from 'three'
import type { Palette } from '../materials/world'
import { height } from '../terrain/land'
import { commercial } from '../terrain/centre'
import type { Place } from './shops'
import { random } from '../terrain/geography'

type Road = { a: T.Vector2; b: T.Vector2; half: number; main: boolean }
export function plotEdges(
  scene: T.Scene,
  standard: Palette['standard'],
  place: Place,
  roads: Road[],
  ctx: CanvasRenderingContext2D,
) {
  const rng = random(314),
    timber = standard('timber'),
    masonry = standard('stonewall'),
    metal = standard('trim')
  const box = new T.BoxGeometry(),
    positions: number[] = [],
    lanes: number[] = []
  const footing = new T.BoxGeometry()
  footing.name = 'Plot support'
  const usable = roads
    .filter((r) => r.half >= 2.1)
    .map((r) => ({ ...r, dir: r.b.clone().sub(r.a).normalize(), length: r.b.distanceTo(r.a) }))
  function frontage(ring: T.Vector2[], center: T.Vector2, hidden = false) {
    let closest = 52,
      road: (typeof usable)[number] | undefined
    let foot = new T.Vector2()
    for (const r of usable) {
      const t = T.MathUtils.clamp(center.clone().sub(r.a).dot(r.dir), 0, r.length)
      const p = r.a.clone().addScaledVector(r.dir, t)
      const distance = p.distanceTo(center)
      if (distance < closest) {
        closest = distance
        road = r
        foot = p
      }
    }
    if (!road) return -1
    let score = Infinity,
      id = -1
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]
      if (a.distanceTo(b) < 2.7) return
      const d = a.clone().lerp(b, 0.5).distanceTo(foot)
      if (d < score) {
        id = i
        score = d
      }
    })
    if (id < 0 || commercial(center.x, center.y)) return id
    const a = ring[id],
      b = ring[(id + 1) % ring.length],
      n = Math.max(1, Math.floor(a.distanceTo(b) / 3.46))
    const entry = a.clone().lerp(b, (Math.floor(n / 2) + 0.5) / n)
    const { dir, half, main } = road
    const normal = new T.Vector2(-dir.y, dir.x)
    if (normal.dot(entry.clone().sub(foot)) < 0) normal.negate()
    const gap = entry.clone().sub(foot).dot(normal) - half
    if (gap < 2.1 || gap > 32) return id
    const edge = foot.clone().addScaledVector(normal, half - 0.14)
    const cross = entry.clone().sub(edge).normalize()
    const side = new T.Vector2(-cross.y, cross.x)
    const point = (t: number, k: number) =>
      edge
        .clone()
        .lerp(entry, t)
        .addScaledVector(side, k * (1.51 + 0.65 * (1 - t) ** 5))
    const steps = Math.ceil(edge.distanceTo(entry))
    ctx.beginPath()
    ctx.moveTo(edge.x, edge.y)
    ctx.lineTo(entry.x, entry.y)
    if (hidden) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
    }
    ctx.strokeStyle = hidden ? '#00ff00' : '#ff0000'
    ctx.lineWidth = 4.1
    ctx.stroke()
    if (hidden) ctx.restore()
    if (!hidden)
      for (let j = 0; j < steps; j++)
        for (const [s, k] of [
          [0, -1],
          [0, 1],
          [1, -1],
          [1, -1],
          [0, 1],
          [1, 1],
        ]) {
          const t = (j + s) / steps,
            p = point(t, k)
          positions.push(
            p.x,
            height(p.x, p.y) + 0.048 + ((main ? 0.115 : 0.087) - 0.048) * (1 - t) ** 10,
            p.y,
          )
          lanes.push(k * 1.52, 1.52)
        }
    if (gap < 5 || rng() > 0.78) return id
    const gate = point(1.91 / gap, 0),
      yaw = Math.atan2(-dir.y, dir.x),
      stone = rng() < 0.39
    if (hidden) return id
    for (const k of [-1, 1]) {
      let prev: T.Vector2 | undefined
      for (let j = 0; j < 4; j++) {
        const p = gate.clone().addScaledVector(dir, k * (2.29 + 1.85 * j))
        if (
          usable.some((r) => {
            if (r === road) return false
            const s = T.MathUtils.clamp(p.clone().sub(r.a).dot(r.dir), 0, r.length)
            return p.distanceToSquared(r.a.clone().addScaledVector(r.dir, s)) < (r.half + 0.72) ** 2
          })
        )
          break
        const y = height(p.x, p.y),
          pier = stone && !j,
          w = pier ? 0.44 : 0.113,
          h = pier ? 1.34 : 0.95
        place(
          footing,
          pier ? masonry : timber,
          pier ? 0xa79c87 : 0x998469,
          p.x,
          y + (h - 0.23) / 2,
          p.y,
          w,
          h + 0.23,
          w,
          yaw,
          0,
          300,
        )
        if (prev) {
          const start = height(prev.x, prev.y),
            delta = y - start
          const m = prev.clone().lerp(p, 0.5)
          for (const z of [0.36, 0.78])
            place(
              box,
              stone ? metal : timber,
              stone ? 0x484240 : 0x998369,
              m.x,
              start + z + delta * 0.5,
              m.y,
              Math.hypot(1.85, delta),
              stone ? 0.019 : 0.074,
              stone ? 0.019 : 0.086,
              yaw,
              Math.atan((k * delta) / 1.85),
              215,
            )
        }
        prev = p
      }
    }
    return id
  }
  function finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(lanes, 2))
    g.computeVertexNormals()
    const aprons = new T.Mesh(g, standard('dust', { side: T.DoubleSide, transparent: true, roughness: 0.91 }))
    aprons.name = 'Gravel entrances'
    aprons.renderOrder = 4
    aprons.receiveShadow = true
    scene.add(aprons)
  }
  return { frontage, finish }
}
