import type { RoadSegment } from '../village/OsmRoads'
import { streetName } from '../village/streetStones'

type IndexedSeg = {
  id: number
  ax: number
  az: number
  bx: number
  bz: number
  dx: number
  dz: number
  len2: number
  tier: 0 | 1 | 2 | 3
  name: string
}

export type MinimapTeleportTarget = {
  x: number
  z: number
  yaw?: number
  street?: string
}

export type StreetMinimapOptions = {
  roads: RoadSegment[]
  onTeleport: (target: MinimapTeleportTarget) => void
  container?: HTMLElement
}

const GRID_CELL = 160
const VIEW_HALF_METERS = 215
const CSS_WIDTH = 164
const CSS_HEIGHT = 126
const SNAP_METERS = 28
const ACTIVE_NAMED_RADIUS = 48
const ACTIVE_UNNAMED_RADIUS = 18

function cellKey(cx: number, cz: number) {
  return (cx + 32768) * 65536 + (cz + 32768)
}

function classifyRoad(seg: RoadSegment, name: string): 0 | 1 | 2 | 3 {
  const hw = seg.tags.highway
  if (['primary', 'secondary', 'trunk'].includes(hw) || /^R\s*44$/i.test(seg.tags.ref || '')) return 3
  if (['path', 'footway', 'steps'].includes(hw)) return 0
  if (name || seg.main || ['residential', 'tertiary', 'unclassified', 'living_street'].includes(hw)) return 2
  return 1
}

function shortRoadLabel(name: string) {
  return name.replace(/\s+(Road|Street|Avenue|Close|Way|Circle|Drive)\b/i, '')
}

function fallbackAreaName(x: number, z: number) {
  if (z > 1050) return 'Cape Hangklip'
  if (x < -300 && z < -150) return 'False Bay'
  if (x > -240 && x < 120 && z > -980 && z < -220) return 'Main Beach'
  if (x >= 80 && x <= 1150 && z <= -640 && z >= -1120) return 'Buffels River'
  return 'Pringle Bay'
}

export class StreetMinimapHUD {
  private readonly root: HTMLElement
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly streetEl: HTMLElement
  private readonly hintEl: HTMLElement

  private readonly segments: IndexedSeg[] = []
  private readonly grid = new Map<number, IndexedSeg[]>()
  private readonly activeSegs: IndexedSeg[] = []
  private readonly labelCandidates = new Map<string, { sx: number; sy: number; dist2: number; active: boolean }>()
  private readonly placedLabels: { x: number; y: number; hw: number; hh: number }[] = []
  private readonly seenStamp: Uint32Array
  private stamp = 0

  private readonly onTeleport: (target: MinimapTeleportTarget) => void
  private dpr = 1

  private camX = 0
  private camZ = 0
  private camYaw = 0
  private lastDrawX = Infinity
  private lastDrawZ = Infinity
  private lastDrawYaw = Infinity
  private lastStreetText = ''
  private lastHintText = ''
  private dirty = true

  private hover: {
    x: number
    z: number
    seg: IndexedSeg | null
    snapped: boolean
  } | null = null

  constructor({ roads, onTeleport, container = document.body }: StreetMinimapOptions) {
    this.onTeleport = onTeleport

    // Build lightweight spatial index over OSM road segments.
    for (let i = 0; i < roads.length; i++) {
      const r = roads[i]
      const ax = r.a.x,
        az = r.a.y
      const bx = r.b.x,
        bz = r.b.y
      const dx = bx - ax,
        dz = bz - az
      const len2 = dx * dx + dz * dz
      if (len2 < 1e-4) continue
      const name = streetName(r.tags)
      const seg: IndexedSeg = {
        id: this.segments.length,
        ax,
        az,
        bx,
        bz,
        dx,
        dz,
        len2,
        tier: classifyRoad(r, name),
        name,
      }
      this.segments.push(seg)
      const minCx = Math.floor(Math.min(ax, bx) / GRID_CELL)
      const maxCx = Math.floor(Math.max(ax, bx) / GRID_CELL)
      const minCz = Math.floor(Math.min(az, bz) / GRID_CELL)
      const maxCz = Math.floor(Math.max(az, bz) / GRID_CELL)
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const key = cellKey(cx, cz)
          let bucket = this.grid.get(key)
          if (!bucket) this.grid.set(key, (bucket = []))
          bucket.push(seg)
        }
      }
    }
    this.seenStamp = new Uint32Array(this.segments.length)

    // Transparent, minimal bottom-right street map showing only roads and street names.
    this.root = document.createElement('div')
    this.root.id = 'minimap-hud'
    this.root.setAttribute('aria-label', 'Interactive street minimap')

    const header = document.createElement('div')
    header.className = 'minimap-header'

    this.streetEl = document.createElement('span')
    this.streetEl.className = 'minimap-street'
    this.streetEl.textContent = 'Pringle Bay'

    header.append(this.streetEl)

    const wrap = document.createElement('div')
    wrap.className = 'minimap-canvas-wrap'

    this.canvas = document.createElement('canvas')
    this.canvas.className = 'minimap-canvas'
    this.ctx = this.canvas.getContext('2d')!
    this.resizeCanvas()

    this.hintEl = document.createElement('div')
    this.hintEl.className = 'minimap-hint'

    wrap.append(this.canvas, this.hintEl)
    this.root.append(header, wrap)
    container.appendChild(this.root)

    this.canvas.addEventListener('pointermove', this.handlePointerMove)
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave)
    this.canvas.addEventListener('click', this.handleClick)
    window.addEventListener('resize', this.resizeCanvas)
  }

  private resizeCanvas = () => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.round(CSS_WIDTH * this.dpr)
    this.canvas.height = Math.round(CSS_HEIGHT * this.dpr)
    this.canvas.style.width = CSS_WIDTH + 'px'
    this.canvas.style.height = CSS_HEIGHT + 'px'
    this.dirty = true
  }

  public update(position: { x: number; z: number }, yaw: number) {
    this.camX = position.x
    this.camZ = position.z
    this.camYaw = yaw
    const moved = Math.hypot(this.camX - this.lastDrawX, this.camZ - this.lastDrawZ)
    const turned = Math.abs(this.camYaw - this.lastDrawYaw)
    if (!this.dirty && moved < 0.25 && turned < 0.004) return
    this.draw()
  }

  private screenToWorld(sx: number, sy: number) {
    const scale = CSS_WIDTH / (VIEW_HALF_METERS * 2)
    const rx = (sx - CSS_WIDTH * 0.5) / scale
    const ry = (sy - CSS_HEIGHT * 0.5) / scale
    const c = Math.cos(this.camYaw)
    const s = Math.sin(this.camYaw)
    return {
      x: this.camX + rx * c + ry * s,
      z: this.camZ - rx * s + ry * c,
    }
  }

  private findNearestSegment(wx: number, wz: number, maxDist: number) {
    const cx = Math.floor(wx / GRID_CELL)
    const cz = Math.floor(wz / GRID_CELL)
    let bestSeg: IndexedSeg | null = null
    let bestD2 = maxDist * maxDist
    let bestX = wx
    let bestZ = wz
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = this.grid.get(cellKey(cx + dx, cz + dz))
        if (!bucket) continue
        for (let i = 0; i < bucket.length; i++) {
          const seg = bucket[i]
          let t = ((wx - seg.ax) * seg.dx + (wz - seg.az) * seg.dz) / seg.len2
          if (t < 0) t = 0
          else if (t > 1) t = 1
          const px = seg.ax + seg.dx * t
          const pz = seg.az + seg.dz * t
          const d2 = (wx - px) * (wx - px) + (wz - pz) * (wz - pz)
          if (d2 < bestD2) {
            bestD2 = d2
            bestSeg = seg
            bestX = px
            bestZ = pz
          }
        }
      }
    }
    return bestSeg ? { seg: bestSeg, x: bestX, z: bestZ, dist: Math.sqrt(bestD2) } : null
  }

  private setHint(text: string) {
    if (text === this.lastHintText) return
    this.lastHintText = text
    this.hintEl.textContent = text
    this.hintEl.classList.toggle('visible', text.length > 0)
  }

  private handlePointerMove = (e: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect()
    const sx = ((e.clientX - rect.left) / rect.width) * CSS_WIDTH
    const sy = ((e.clientY - rect.top) / rect.height) * CSS_HEIGHT
    const world = this.screenToWorld(sx, sy)
    const hit = this.findNearestSegment(world.x, world.z, SNAP_METERS)
    if (hit) {
      this.hover = { x: hit.x, z: hit.z, seg: hit.seg, snapped: true }
      this.canvas.style.cursor = 'pointer'
      this.setHint(hit.seg.name ? `Jump · ${hit.seg.name}` : 'Jump to road')
    } else {
      this.hover = { x: world.x, z: world.z, seg: null, snapped: false }
      this.canvas.style.cursor = 'crosshair'
      this.setHint('Click to move here')
    }
    this.dirty = true
    this.draw()
  }

  private handlePointerLeave = () => {
    if (!this.hover) return
    this.hover = null
    this.canvas.style.cursor = ''
    this.setHint('')
    this.dirty = true
    this.draw()
  }

  private handleClick = (e: MouseEvent) => {
    e.stopPropagation()
    const rect = this.canvas.getBoundingClientRect()
    const sx = ((e.clientX - rect.left) / rect.width) * CSS_WIDTH
    const sy = ((e.clientY - rect.top) / rect.height) * CSS_HEIGHT
    const world = this.screenToWorld(sx, sy)
    const hit = this.findNearestSegment(world.x, world.z, SNAP_METERS)
    if (hit) {
      const roadYawA = Math.atan2(-hit.seg.dx, -hit.seg.dz)
      const roadYawB = Math.atan2(hit.seg.dx, hit.seg.dz)
      const diffA = Math.abs(Math.atan2(Math.sin(roadYawA - this.camYaw), Math.cos(roadYawA - this.camYaw)))
      const diffB = Math.abs(Math.atan2(Math.sin(roadYawB - this.camYaw), Math.cos(roadYawB - this.camYaw)))
      const alignedYaw = diffA <= diffB ? roadYawA : roadYawB
      this.onTeleport({
        x: hit.x,
        z: hit.z,
        yaw: alignedYaw,
        street: hit.seg.name || undefined,
      })
    } else {
      this.onTeleport({
        x: world.x,
        z: world.z,
      })
    }
  }

  private considerStreetLabel(name: string, x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, active: boolean) {
    if (!name) return
    const mx = (x1 + x2) * 0.5
    const my = (y1 + y2) * 0.5
    if (mx < 16 || mx > CSS_WIDTH - 16 || my < 12 || my > CSS_HEIGHT - 12) return
    const d2 = (mx - cx) * (mx - cx) + (my - cy) * (my - cy)
    const prev = this.labelCandidates.get(name)
    if (!prev || d2 < prev.dist2) {
      this.labelCandidates.set(name, { sx: mx, sy: my, dist2: d2, active })
    }
  }

  private draw() {
    this.dirty = false
    this.lastDrawX = this.camX
    this.lastDrawZ = this.camZ
    this.lastDrawYaw = this.camYaw

    const near = this.findNearestSegment(this.camX, this.camZ, ACTIVE_NAMED_RADIUS)
    let activeName = ''
    if (near && near.seg.name) {
      activeName = near.seg.name
    } else if (near && near.dist <= ACTIVE_UNNAMED_RADIUS) {
      activeName = ''
    }
    const displayText = activeName || fallbackAreaName(this.camX, this.camZ)
    if (displayText !== this.lastStreetText) {
      this.lastStreetText = displayText
      this.streetEl.textContent = displayText
    }

    const ctx = this.ctx
    const dpr = this.dpr
    const w = CSS_WIDTH
    const h = CSS_HEIGHT
    const cx = w * 0.5
    const cy = h * 0.5
    const scale = w / (VIEW_HALF_METERS * 2)

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    const cosY = Math.cos(this.camYaw)
    const sinY = Math.sin(this.camYaw)
    const toScreenX = (wx: number, wz: number) => {
      const dx = wx - this.camX
      const dz = wz - this.camZ
      return cx + (dx * cosY - dz * sinY) * scale
    }
    const toScreenY = (wx: number, wz: number) => {
      const dx = wx - this.camX
      const dz = wz - this.camZ
      return cy + (dx * sinY + dz * cosY) * scale
    }

    const radiusCells = Math.ceil((VIEW_HALF_METERS * 1.45) / GRID_CELL)
    const camCellX = Math.floor(this.camX / GRID_CELL)
    const camCellZ = Math.floor(this.camZ / GRID_CELL)
    this.stamp = (this.stamp + 1) >>> 0
    if (this.stamp === 0) {
      this.seenStamp.fill(0)
      this.stamp = 1
    }
    const stamp = this.stamp

    const activeSegs = this.activeSegs
    activeSegs.length = 0
    this.labelCandidates.clear()

    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)'
    ctx.shadowBlur = 3

    // Surrounding context roads by tier, floating directly over the transparent viewport.
    for (let tier = 0; tier <= 3; tier++) {
      ctx.beginPath()
      let any = false
      for (let gz = -radiusCells; gz <= radiusCells; gz++) {
        for (let gx = -radiusCells; gx <= radiusCells; gx++) {
          const bucket = this.grid.get(cellKey(camCellX + gx, camCellZ + gz))
          if (!bucket) continue
          for (let i = 0; i < bucket.length; i++) {
            const seg = bucket[i]
            if (seg.tier !== tier) continue
            if (this.seenStamp[seg.id] === stamp) continue
            this.seenStamp[seg.id] = stamp
            const x1 = toScreenX(seg.ax, seg.az)
            const y1 = toScreenY(seg.ax, seg.az)
            const x2 = toScreenX(seg.bx, seg.bz)
            const y2 = toScreenY(seg.bx, seg.bz)
            if (
              Math.max(x1, x2) < -8 ||
              Math.min(x1, x2) > w + 8 ||
              Math.max(y1, y2) < -8 ||
              Math.min(y1, y2) > h + 8
            )
              continue
            if (activeName && seg.name === activeName) {
              activeSegs.push(seg)
              this.considerStreetLabel(seg.name, x1, y1, x2, y2, cx, cy, true)
              continue
            }
            if (seg.name && tier >= 2) {
              this.considerStreetLabel(seg.name, x1, y1, x2, y2, cx, cy, false)
            }
            ctx.moveTo(x1, y1)
            ctx.lineTo(x2, y2)
            any = true
          }
        }
      }
      if (!any) continue
      if (tier === 0) {
        ctx.strokeStyle = 'rgba(210, 224, 232, 0.28)'
        ctx.lineWidth = 0.95
      } else if (tier === 1) {
        ctx.strokeStyle = 'rgba(222, 234, 240, 0.38)'
        ctx.lineWidth = 1.4
      } else if (tier === 2) {
        ctx.strokeStyle = 'rgba(238, 246, 250, 0.54)'
        ctx.lineWidth = 2.0
      } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
        ctx.lineWidth = 2.8
      }
      ctx.stroke()
    }

    // Active street centerline highlighted prominently in warm gold.
    if (activeSegs.length > 0) {
      ctx.beginPath()
      for (let i = 0; i < activeSegs.length; i++) {
        const seg = activeSegs[i]
        ctx.moveTo(toScreenX(seg.ax, seg.az), toScreenY(seg.ax, seg.az))
        ctx.lineTo(toScreenX(seg.bx, seg.bz), toScreenY(seg.bx, seg.bz))
      }
      ctx.strokeStyle = 'rgba(255, 207, 138, 0.34)'
      ctx.lineWidth = 5.5
      ctx.stroke()
      ctx.strokeStyle = '#ffcf8a'
      ctx.lineWidth = 2.7
      ctx.stroke()
    }

    // Hover indicator on interactive road points.
    if (this.hover) {
      if (this.hover.seg) {
        const seg = this.hover.seg
        ctx.beginPath()
        ctx.moveTo(toScreenX(seg.ax, seg.az), toScreenY(seg.ax, seg.az))
        ctx.lineTo(toScreenX(seg.bx, seg.bz), toScreenY(seg.bx, seg.bz))
        ctx.strokeStyle = 'rgba(255, 224, 172, 0.88)'
        ctx.lineWidth = 3.2
        ctx.stroke()
      }
      const hx = toScreenX(this.hover.x, this.hover.z)
      const hy = toScreenY(this.hover.x, this.hover.z)
      ctx.beginPath()
      ctx.arc(hx, hy, this.hover.snapped ? 5.5 : 4.2, 0, Math.PI * 2)
      ctx.strokeStyle = this.hover.snapped ? '#ffcf8a' : 'rgba(255, 255, 255, 0.7)'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(hx, hy, 2, 0, Math.PI * 2)
      ctx.fillStyle = this.hover.snapped ? '#ffcf8a' : '#ffffff'
      ctx.fill()
    }

    // Render crisp nearby street names with collision avoidance.
    if (this.labelCandidates.size > 0) {
      ctx.font = '600 8.5px Inter, Arial, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 2.6
      ctx.strokeStyle = 'rgba(10, 18, 22, 0.82)'
      const placed = this.placedLabels
      placed.length = 0
      // Reserve center space around the camera marker.
      placed.push({ x: cx, y: cy, hw: 14, hh: 14 })

      const entries = [...this.labelCandidates.entries()].sort((a, b) => {
        if (a[1].active !== b[1].active) return a[1].active ? -1 : 1
        return a[1].dist2 - b[1].dist2
      })

      for (let i = 0; i < entries.length && placed.length < 7; i++) {
        const [name, info] = entries[i]
        const text = shortRoadLabel(name)
        const hw = ctx.measureText(text).width * 0.5 + 4
        const hh = 6
        let blocked = false
        for (let j = 0; j < placed.length; j++) {
          const p = placed[j]
          if (Math.abs(p.x - info.sx) < p.hw + hw && Math.abs(p.y - info.sy) < p.hh + hh) {
            blocked = true
            break
          }
        }
        if (blocked) continue
        placed.push({ x: info.sx, y: info.sy, hw, hh })
        ctx.strokeText(text, info.sx, info.sy)
        ctx.fillStyle = info.active ? '#ffcf8a' : 'rgba(244, 249, 252, 0.88)'
        ctx.fillText(text, info.sx, info.sy)
      }
    }

    // Heading-up North pip along the minimap edge.
    const northAngle = this.camYaw - Math.PI * 0.5
    const r = Math.min(cx, cy) - 9
    const nx = cx + Math.cos(northAngle) * r
    const ny = cy + Math.sin(northAngle) * r
    ctx.font = '700 8.5px Inter, Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffcf8a'
    ctx.fillText('N', nx, ny)

    // Camera heading cone (pointing straight up in heading-up mode) + red marker at minimap center.
    ctx.shadowBlur = 0
    const coneAngle = -Math.PI * 0.5
    const coneSpread = 0.44
    const coneRadius = 22
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coneRadius)
    grad.addColorStop(0, 'rgba(240, 84, 79, 0.62)')
    grad.addColorStop(1, 'rgba(240, 84, 79, 0)')
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, coneRadius, coneAngle - coneSpread, coneAngle + coneSpread)
    ctx.closePath()
    ctx.fillStyle = grad
    ctx.fill()

    ctx.beginPath()
    ctx.arc(cx, cy, 3.8, 0, Math.PI * 2)
    ctx.fillStyle = '#f0544f'
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
  }

  public dispose() {
    this.canvas.removeEventListener('pointermove', this.handlePointerMove)
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave)
    this.canvas.removeEventListener('click', this.handleClick)
    window.removeEventListener('resize', this.resizeCanvas)
    this.root.remove()
  }
}
