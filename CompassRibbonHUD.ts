type BearingLandmark = {
  label: string
  x: number
  z: number
  minDist: number
  fadeDist: number
}

// World coordinates aligned to geoProjection.ts (+X East, -Z True North, +Z True South).
const COMPASS_LANDMARKS: readonly BearingLandmark[] = [
  { label: 'Cape Hangklip', x: -192, z: 1926, minDist: 110, fadeDist: 240 },
  { label: 'False Bay / Strand', x: -222, z: -25757, minDist: 200, fadeDist: 400 },
  { label: 'Buffels River', x: 140, z: -920, minDist: 85, fadeDist: 190 },
]

const HALF_FOV_DEG = 68
const CSS_HEIGHT = 40

function wrapDeg(deg: number) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180
  if (d < -180) d += 360
  return d
}

function cardinalLabel(deg: number) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return dirs[Math.round(deg / 45) % 8]
}

export class CompassRibbonHUD {
  private readonly root: HTMLElement
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly readoutEl: HTMLElement
  private readonly toggleBtn: HTMLButtonElement | null
  private readonly resizeObserver: ResizeObserver | null = null

  private dpr = 1
  private cssWidth = 360
  private visible = true
  private camX = 0
  private camZ = 0
  private camYaw = 0
  private lastX = Infinity
  private lastZ = Infinity
  private lastYaw = Infinity
  private lastReadout = ''
  private dirty = true
  private readonly placed: { x: number; halfW: number }[] = []

  constructor(container: HTMLElement = document.body) {
    this.root = document.createElement('div')
    this.root.id = 'compass-ribbon'
    this.root.setAttribute('role', 'region')
    this.root.setAttribute('aria-label', 'Compass heading and landmark bearings')

    this.canvas = document.createElement('canvas')
    this.canvas.className = 'compass-ribbon-canvas'
    this.ctx = this.canvas.getContext('2d')!

    this.readoutEl = document.createElement('div')
    this.readoutEl.className = 'compass-ribbon-readout'
    this.readoutEl.textContent = '000° N'

    this.root.append(this.canvas, this.readoutEl)
    container.appendChild(this.root)

    this.toggleBtn = document.getElementById('compass-toggle') as HTMLButtonElement | null
    if (this.toggleBtn) {
      this.toggleBtn.setAttribute('aria-pressed', 'true')
      this.toggleBtn.onclick = () => this.toggle()
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize())
      this.resizeObserver.observe(this.root)
    }
    this.resize()
    window.addEventListener('resize', this.resize)
  }

  private resize = () => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    const available = this.root.clientWidth > 40 ? this.root.clientWidth - 20 : 360
    const nextW = Math.max(150, Math.round(available))
    if (
      nextW === this.cssWidth &&
      this.canvas.width === Math.round(nextW * this.dpr) &&
      this.canvas.height === Math.round(CSS_HEIGHT * this.dpr)
    )
      return
    this.cssWidth = nextW
    this.canvas.width = Math.round(this.cssWidth * this.dpr)
    this.canvas.height = Math.round(CSS_HEIGHT * this.dpr)
    this.canvas.style.width = this.cssWidth + 'px'
    this.canvas.style.height = CSS_HEIGHT + 'px'
    this.dirty = true
    if (this.visible && Number.isFinite(this.lastYaw)) this.draw()
  }

  public isVisible() {
    return this.visible
  }

  public setVisible(next: boolean) {
    this.visible = next
    this.root.hidden = !next
    if (this.toggleBtn) this.toggleBtn.setAttribute('aria-pressed', String(next))
    if (next) {
      this.dirty = true
      this.resize()
      this.draw()
    }
  }

  public toggle() {
    this.setVisible(!this.visible)
  }

  public update(position: { x: number; z: number }, yaw: number) {
    this.camX = position.x
    this.camZ = position.z
    this.camYaw = yaw
    if (!this.visible) return
    const moved = Math.hypot(this.camX - this.lastX, this.camZ - this.lastZ)
    const turned = Math.abs(this.camYaw - this.lastYaw)
    if (!this.dirty && moved < 2.0 && turned < 0.003) return
    this.draw()
  }

  private draw() {
    this.dirty = false
    this.lastX = this.camX
    this.lastZ = this.camZ
    this.lastYaw = this.camYaw

    // World -Z is True North (0 deg), +X is East (90 deg), +Z is South (180 deg).
    const headingDeg = (((-this.camYaw * 180) / Math.PI) % 360 + 360) % 360
    const rounded = Math.round(headingDeg) % 360
    const readout = `${String(rounded).padStart(3, '0')}° ${cardinalLabel(rounded)}`
    if (readout !== this.lastReadout) {
      this.lastReadout = readout
      this.readoutEl.textContent = readout
    }

    const ctx = this.ctx
    const w = this.cssWidth
    const h = CSS_HEIGHT
    const cx = w * 0.5
    const pxPerDeg = w / (HALF_FOV_DEG * 2)
    const tickY = 18

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    // Subtle crisp horizontal baseline (transparent HUD style).
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
    ctx.lineWidth = 1.15
    ctx.beginPath()
    ctx.moveTo(10, tickY)
    ctx.lineTo(w - 10, tickY)
    ctx.stroke()

    // Cardinal, intercardinal, and 15-degree graduation ticks.
    const startDeg = Math.floor((headingDeg - HALF_FOV_DEG) / 15) * 15
    const endDeg = Math.ceil((headingDeg + HALF_FOV_DEG) / 15) * 15
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'

    for (let deg = startDeg; deg <= endDeg; deg += 15) {
      const norm = ((deg % 360) + 360) % 360
      const delta = wrapDeg(norm - headingDeg)
      if (Math.abs(delta) > HALF_FOV_DEG) continue
      const x = cx + delta * pxPerDeg
      const edgeAlpha = Math.max(0, Math.min(1, (HALF_FOV_DEG - Math.abs(delta)) / 14))
      const isCardinal = norm % 90 === 0
      const isInter = !isCardinal && norm % 45 === 0

      ctx.beginPath()
      ctx.moveTo(x, tickY)
      ctx.lineTo(x, tickY - (isCardinal ? 6.5 : isInter ? 4.8 : 2.8))
      ctx.strokeStyle = isCardinal
        ? norm === 0
          ? `rgba(255, 207, 138, ${0.98 * edgeAlpha})`
          : `rgba(255, 255, 255, ${0.92 * edgeAlpha})`
        : `rgba(255, 255, 255, ${0.54 * edgeAlpha})`
      ctx.lineWidth = isCardinal ? 1.65 : 1.1
      ctx.stroke()

      if (isCardinal) {
        const letter = norm === 0 ? 'N' : norm === 90 ? 'E' : norm === 180 ? 'S' : 'W'
        ctx.font = '700 11.5px Inter, Arial, sans-serif'
        ctx.fillStyle =
          norm === 0
            ? `rgba(255, 207, 138, ${0.99 * edgeAlpha})`
            : `rgba(255, 255, 255, ${0.97 * edgeAlpha})`
        ctx.fillText(letter, x, tickY - 7)
      } else if (isInter) {
        const label = norm === 45 ? 'NE' : norm === 135 ? 'SE' : norm === 225 ? 'SW' : 'NW'
        ctx.font = '600 9.5px Inter, Arial, sans-serif'
        ctx.fillStyle = `rgba(240, 246, 250, ${0.84 * edgeAlpha})`
        ctx.fillText(label, x, tickY - 6)
      }
    }

    // Center hairline indicator.
    ctx.beginPath()
    ctx.moveTo(cx, tickY - 3.5)
    ctx.lineTo(cx, tickY + 4.5)
    ctx.strokeStyle = 'rgba(255, 207, 138, 0.95)'
    ctx.lineWidth = 1.7
    ctx.stroke()

    // Live bearing markers for key landmarks (Cape Hangklip, False Bay / Strand, Buffels River).
    const placed = this.placed
    placed.length = 0
    ctx.font = '600 10px Inter, Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'

    for (let i = 0; i < COMPASS_LANDMARKS.length; i++) {
      const lm = COMPASS_LANDMARKS[i]
      const dx = lm.x - this.camX
      const dz = lm.z - this.camZ
      const dist = Math.hypot(dx, dz)
      if (dist <= lm.minDist) continue
      const distAlpha = Math.min(1, (dist - lm.minDist) / (lm.fadeDist - lm.minDist))

      const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360
      const delta = wrapDeg(bearingDeg - headingDeg)
      if (Math.abs(delta) > HALF_FOV_DEG - 4) continue
      const angAlpha = Math.max(0, Math.min(1, (HALF_FOV_DEG - 4 - Math.abs(delta)) / 14))
      const alpha = distAlpha * angAlpha
      if (alpha < 0.04) continue

      const x = cx + delta * pxPerDeg
      const halfW = ctx.measureText(lm.label).width * 0.5 + 6

      // Tiny gold diamond marker on the horizon tick rail.
      ctx.save()
      ctx.translate(x, tickY + 2)
      ctx.rotate(Math.PI * 0.25)
      ctx.fillStyle = `rgba(255, 207, 138, ${0.92 * alpha})`
      ctx.fillRect(-2.2, -2.2, 4.4, 4.4)
      ctx.restore()

      let overlaps = false
      for (let j = 0; j < placed.length; j++) {
        if (Math.abs(placed[j].x - x) < placed[j].halfW + halfW) {
          overlaps = true
          break
        }
      }
      if (!overlaps) {
        placed.push({ x, halfW })
        ctx.fillStyle = `rgba(244, 248, 250, ${0.88 * alpha})`
        ctx.fillText(lm.label, x, tickY + 7)
      }
    }
  }

  public dispose() {
    this.resizeObserver?.disconnect()
    window.removeEventListener('resize', this.resize)
    this.root.remove()
  }
}
