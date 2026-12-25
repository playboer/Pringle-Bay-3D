import * as T from 'three'

const tapSlop = 10
const doubleTapMs = 350
const doubleTapRadius = 40
const stepSeconds = 0.88

type Point = { x: number; y: number; time: number }
type Contact = Point & { id: number; lastX: number; lastY: number; dragging: boolean }

export function gestures(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  angles: T.Euler,
  velocity: T.Vector3,
  onUserInput?: () => void,
  onAnglesChanged?: () => void,
) {
  const hint = document.getElementById('gestures')!
  const marker = document.getElementById('tap-marker')!
  const localAim = new T.Vector3()
  let contact: Contact | undefined
  let lastTap: Point | undefined
  let remaining = 0
  let cruising = false

  function stop() {
    if (remaining > 0 || cruising) velocity.set(0, 0, 0)
    cruising = false
    remaining = 0
    contact = lastTap = undefined
    hint.classList.remove('flying')
  }

  function tap(x: number, y: number, time: number) {
    onUserInput?.()
    if (cruising) {
      stop()
      return
    }
    const double =
      lastTap &&
      time - lastTap.time <= doubleTapMs &&
      Math.hypot(lastTap.x - x, lastTap.y - y) <= doubleTapRadius
    lastTap = double ? undefined : { x, y, time }
    cruising = !!double
    hint.classList.toggle('flying', cruising)
    // Start the first step immediately. A second tap extends it into continuous flight.
    remaining = cruising ? 0 : stepSeconds
    const rect = canvas.getBoundingClientRect()
    localAim
      .set((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height, 0.5)
      .applyMatrix4(camera.projectionMatrixInverse)
      .normalize()
    marker.style.left = x + 'px'
    marker.style.top = y + 'px'
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      marker.animate(
        [
          { opacity: 1, scale: '.5' },
          { opacity: 0, scale: '1.6' },
        ],
        { duration: 420, easing: 'ease-out' },
      )
    }
  }

  canvas.onpointerdown = (e) => {
    // Discard multi-finger gestures so lifting a finger never counts as a tap.
    if (!e.isPrimary || contact) {
      contact = lastTap = undefined
      return
    }
    canvas.setPointerCapture(e.pointerId)
    contact = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      time: e.timeStamp,
      dragging: false,
    }
  }
  canvas.onpointermove = (e) => {
    if (!contact || contact.id !== e.pointerId) return
    const touch = e.pointerType === 'touch'
    if (touch && !contact.dragging && Math.hypot(e.clientX - contact.x, e.clientY - contact.y) < tapSlop)
      return
    contact.dragging = true
    onUserInput?.()
    lastTap = undefined
    const sensitivity = touch ? 0.005 : 0.003
    angles.y -= (e.clientX - contact.lastX) * sensitivity
    angles.x = T.MathUtils.clamp(angles.x - (e.clientY - contact.lastY) * sensitivity, -1.55, 1.55)
    onAnglesChanged?.()
    contact.lastX = e.clientX
    contact.lastY = e.clientY
  }
  canvas.onpointerup = (e) => {
    if (!contact || contact.id !== e.pointerId) return
    const start = contact
    contact = undefined
    if (
      e.pointerType === 'touch' &&
      !start.dragging &&
      e.timeStamp - start.time < 420 &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < tapSlop
    ) {
      tap(e.clientX, e.clientY, e.timeStamp)
    }
  }
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    if (contact?.id === e.pointerId) stop()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })

  function advance(move: T.Vector3, dt: number, clearance: number) {
    if (move.lengthSq() > 0) {
      if (cruising || remaining > 0) stop()
      return
    }
    if (!cruising && remaining <= 0) return
    const speed = T.MathUtils.clamp(7 + clearance * 0.24, 7, 95)
    move
      .copy(localAim)
      .applyQuaternion(camera.quaternion)
      .multiplyScalar(speed * (cruising ? 1.65 : 1))
    remaining = Math.max(0, remaining - dt)
  }
  return { advance, stop }
}
