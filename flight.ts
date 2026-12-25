import * as T from 'three'
import { streetView, villageViews } from './villageViews'
import { ceiling, type coastalLimit } from './coastalLimit'
import { gestures } from './gestures'
import { X as oldX, Z as oldZ } from '../terrain/geography'
import { legacyOrigin } from '../terrain/geoProjection'
import { height } from '../terrain/land'
import type { R44Boundary } from './r44Boundary'
import { atStation } from '../village/HangklipCorridor'
import { sideView } from '../village/SideStreetsCorridor'
import { onAnne } from '../village/AnneCorridor'
import { onBuffels } from '../village/BuffelsCorridor'
import type { BuildingCollider } from '../village/OsmBuildings'
import type { RoadSegment } from '../village/OsmRoads'
import { createSurfaceAndCollision } from './buildingCollision'

export type NavMode = 'flight' | 'walk'

export type CameraState = {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  mode: NavMode
}

export type FlyToTarget = {
  x: number
  z: number
  y?: number
  yaw?: number
  pitch?: number
  fov?: number
  mode?: NavMode
  duration?: number
  instant?: boolean
  easing?: 'inOut' | 'out'
  arc?: number
}

export type FlightOptions = {
  roads?: RoadSegment[]
  colliders?: BuildingCollider[]
  onCameraUpdate?: (state: CameraState) => void
  onModeChange?: (mode: NavMode) => void
  onToggleCompass?: () => void
  onToggleAudio?: () => void
  onSetSunAngle?: (deg: number) => void
}

type LookLimits = {
  minYawOffsetDeg: number
  maxYawOffsetDeg: number
  minPitchDeg: number
  maxPitchDeg: number
}

type PresetDef = {
  id: string
  label: string
  mode: NavMode
  fov: number
  pose: number[]
  lookLimits?: LookLimits
}

const EYE_HEIGHT = 1.65
const FLIGHT_MIN_CLEARANCE = 1.95
const WALK_SPEED = 5.0
const SPRINT_SPEED = 9.5
const FLIGHT_BOOST_MULTIPLIER = 2.0
const FLIGHT_MAX_SPEED = 260

function adaptiveFlightSpeed(agl: number) {
  // Slow & precise near streets/beach (~7.5-10 m/s), progressively faster gliding at altitude.
  return T.MathUtils.clamp(6.5 + Math.pow(Math.max(0, agl), 0.86) * 0.92, 6.5, 175)
}

function shortestAngleDelta(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3)
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type
    return type !== 'range' && type !== 'button' && type !== 'checkbox' && type !== 'radio'
  }
  return false
}

export function flight(
  camera: T.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  boundary: R44Boundary,
  coast: ReturnType<typeof coastalLimit>,
  setSun: (v: number) => void,
  options?: FlightOptions,
) {
  const origin = legacyOrigin(),
    X = (u: number) => oldX(u) + origin.x,
    Z = (v: number) => oldZ(v) + origin.z
  const surface = createSurfaceAndCollision(options?.colliders, options?.roads)
  const groundAt = (x: number, z: number) => Math.max(0, height(x, z)) + surface.roadSurfaceOffset(x, z)

  const street = (i: number) => {
    const pose = streetView(i)
    pose[5] += pose[2] + height(pose[0], pose[1])
    return pose
  }

  // Curated viewpoints derived from actual DEM, OSM road traces, and coastline geometry.
  const buffelsStart = onBuffels(740, 0)

  const presets: PresetDef[] = [
    {
      id: 'bay',
      label: 'Aerial Bay Overview',
      mode: 'flight',
      fov: 55,
      pose: [X(658), Z(338), 433, X(309), Z(620), 12],
      // Limit rotation to Pringle Bay & Hangklip mountain extents (compass ~185° S to ~279° W)
      lookLimits: { minYawOffsetDeg: -48, maxYawOffsetDeg: 46, minPitchDeg: -65, maxPitchDeg: 18 },
    },
    {
      id: 'beach',
      label: 'Main Beach Swash',
      mode: 'walk',
      fov: 60,
      pose: [-125, -405, EYE_HEIGHT, -340, -760, 2.5],
    },
    {
      id: 'town',
      label: 'Town Center',
      mode: 'walk',
      fov: 62,
      pose: street(0),
    },
    {
      id: 'buffels',
      label: 'Buffels Floodplain',
      mode: 'walk',
      fov: 62,
      pose: [buffelsStart.x, buffelsStart.y, EYE_HEIGHT, 80, -950, groundAt(80, -950) + 1.5],
    },
    {
      id: 'ridge',
      label: 'Cape Hangklip',
      mode: 'flight',
      fov: 55,
      pose: [X(361), Z(989), 92, X(300), Z(443), 25],
      // Limit rotation to Hangklip headland, Pringle Bay & mountain extents (compass ~308° NW across N to ~52° NE)
      lookLimits: { minYawOffsetDeg: -58, maxYawOffsetDeg: 46, minPitchDeg: -55, maxPitchDeg: 22 },
    },
  ]

  const keys = new Set<string>(),
    velocity = new T.Vector3(),
    angles = new T.Euler(0, 0, 0, 'YXZ')
  let speedTrim = 1.0,
    timer = 0
  let mode: NavMode = 'flight'

  // Pre-allocated scratch vectors & state object (zero per-frame allocations).
  const moveVec = new T.Vector3()
  const camState: CameraState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, mode: 'flight' }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  type Transition = {
    elapsed: number
    duration: number
    fromX: number
    fromY: number
    fromZ: number
    fromYaw: number
    fromPitch: number
    fromFov: number
    toX: number
    toY: number
    toZ: number
    deltaYaw: number
    toPitch: number
    toFov: number
    arc: number
    easing: 'inOut' | 'out'
    targetMode: NavMode
  }
  type ActiveLookLimit = {
    centerYaw: number
    minYawOffset: number
    maxYawOffset: number
    minPitch: number
    maxPitch: number
    originX: number
    originZ: number
  }
  let activeLookLimit: ActiveLookLimit | null = null

  function clampActiveLook() {
    if (!activeLookLimit || transition) return
    const rel = shortestAngleDelta(activeLookLimit.centerYaw, angles.y)
    const clampedRel = T.MathUtils.clamp(rel, activeLookLimit.minYawOffset, activeLookLimit.maxYawOffset)
    if (clampedRel !== rel) {
      angles.y = activeLookLimit.centerYaw + clampedRel
    }
    angles.x = T.MathUtils.clamp(angles.x, activeLookLimit.minPitch, activeLookLimit.maxPitch)
  }

  let transition: Transition | null = null

  function cancelTransition() {
    if (!transition) return
    transition = null
    velocity.set(0, 0, 0)
  }

  const modeBtn = document.getElementById('mode-toggle') as HTMLButtonElement | null
  const modeLabel = modeBtn?.querySelector<HTMLElement>('[data-mode-label]') ?? null

  function syncModeUI() {
    document.body.dataset.navMode = mode
    if (modeBtn) {
      modeBtn.setAttribute('aria-pressed', String(mode === 'walk'))
      modeBtn.dataset.mode = mode
      modeBtn.title =
        mode === 'walk' ? 'Ground Walk (press G for Free Flight)' : 'Free Flight (press G for Ground Walk)'
    }
    if (modeLabel) {
      modeLabel.textContent = mode === 'walk' ? 'Ground Walk' : 'Free Flight'
    }
  }

  function setMode(next: NavMode, announce = true) {
    if (mode === next) {
      syncModeUI()
      return
    }
    mode = next
    velocity.y = 0
    if (mode === 'walk') {
      activeLookLimit = null
      surface.resolveBuildings(camera.position)
      boundary.constrain(camera.position)
      coast.constrain(camera.position)
    } else {
      const floor = Math.max(0, height(camera.position.x, camera.position.z)) + FLIGHT_MIN_CLEARANCE
      if (camera.position.y < floor) camera.position.y = floor
    }
    syncModeUI()
    if (announce) {
      options?.onModeChange?.(mode)
      showToast(mode === 'walk' ? 'Ground Walk · 1.65 m' : 'Free Flight')
    }
  }

  function showToast(text: string) {
    const display = document.getElementById('speed')
    if (!display) return
    display.textContent = text
    clearTimeout(timer)
    timer = window.setTimeout(() => (display.textContent = ''), 1200)
  }

  const touch = gestures(canvas, camera, angles, velocity, cancelTransition, clampActiveLook)
  const mobile = matchMedia('(pointer: coarse)')
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('nav button')]

  function resolvePose(pose: number[], targetMode: NavMode) {
    const [x, z, y, tx, tz, ty] = pose
    const target = { x: tx, z: tz }
    boundary.constrain(target)
    coast.constrain(target)
    const p = { x, z }
    boundary.constrain(p)
    coast.constrain(p)
    if (targetMode === 'walk') surface.resolveBuildings(p)
    const destY =
      targetMode === 'walk'
        ? Math.min(ceiling, groundAt(p.x, p.z) + EYE_HEIGHT)
        : Math.min(ceiling, y + Math.max(0, height(p.x, p.z)))
    const lookY = Math.min(ceiling, ty)
    const dx = target.x - p.x
    const dy = lookY - destY
    const dz = target.z - p.z
    const horiz = Math.hypot(dx, dz)
    const destYaw = Math.atan2(-dx, -dz)
    const destPitch = T.MathUtils.clamp(Math.atan2(dy, Math.max(1e-4, horiz)), -1.52, 1.52)
    return { x: p.x, y: destY, z: p.z, yaw: destYaw, pitch: destPitch }
  }

  function flyTo(target: FlyToTarget, preserveLookLimit = false) {
    if (!preserveLookLimit) activeLookLimit = null
    touch.stop()
    keys.clear()
    velocity.set(0, 0, 0)
    const targetMode = target.mode ?? mode
    const p = { x: target.x, z: target.z }
    boundary.constrain(p)
    coast.constrain(p)
    if (targetMode === 'walk') surface.resolveBuildings(p)
    const destY =
      target.y !== undefined
        ? Math.min(ceiling, Math.max(groundAt(p.x, p.z) + (targetMode === 'walk' ? EYE_HEIGHT : FLIGHT_MIN_CLEARANCE), target.y))
        : targetMode === 'walk'
          ? Math.min(ceiling, groundAt(p.x, p.z) + EYE_HEIGHT)
          : Math.min(
              ceiling,
              Math.max(
                groundAt(p.x, p.z) + 18,
                camera.position.y - Math.max(0, height(camera.position.x, camera.position.z)) + Math.max(0, height(p.x, p.z)),
              ),
            )
    const destYaw = target.yaw ?? angles.y
    const destPitch = T.MathUtils.clamp(target.pitch ?? angles.x, -1.52, 1.52)
    const destFov = target.fov ?? (targetMode === 'walk' ? 62 : 55)

    if (target.instant || reducedMotion.matches) {
      transition = null
      camera.position.set(p.x, destY, p.z)
      angles.set(destPitch, destYaw, 0, 'YXZ')
      camera.quaternion.setFromEuler(angles)
      if (camera.fov !== destFov) {
        camera.fov = destFov
        camera.updateProjectionMatrix()
      }
      setMode(targetMode, false)
      options?.onModeChange?.(mode)
      return
    }

    const dist = Math.hypot(p.x - camera.position.x, destY - camera.position.y, p.z - camera.position.z)
    const duration = target.duration ?? T.MathUtils.clamp(1.25 + (dist / 2400) * 0.5, 1.25, 1.75)
    const arc =
      target.arc ??
      (targetMode === 'flight' || mode === 'flight' ? Math.min(85, dist * 0.045) : Math.min(18, dist * 0.015))

    transition = {
      elapsed: 0,
      duration,
      fromX: camera.position.x,
      fromY: camera.position.y,
      fromZ: camera.position.z,
      fromYaw: angles.y,
      fromPitch: angles.x,
      fromFov: camera.fov,
      toX: p.x,
      toY: destY,
      toZ: p.z,
      deltaYaw: shortestAngleDelta(angles.y, destYaw),
      toPitch: destPitch,
      toFov: destFov,
      arc,
      easing: target.easing ?? 'inOut',
      targetMode,
    }
  }

  function select(index: number, poseOverride?: number[], instant = false, modeOverride?: NavMode) {
    const preset = presets[index] ?? presets[0]
    const targetMode = modeOverride ?? (poseOverride ? (poseOverride[2] < 10 ? 'walk' : 'flight') : preset.mode)
    const targetFov = poseOverride ? (index === 2 ? 65 : 55) : preset.fov
    const resolved = resolvePose(poseOverride ?? preset.pose, targetMode)
    buttons.forEach((el, i) => el.setAttribute('aria-current', String(index === i)))
    speedTrim = 1.0
    if (!poseOverride && preset.lookLimits) {
      activeLookLimit = {
        centerYaw: resolved.yaw,
        minYawOffset: T.MathUtils.degToRad(preset.lookLimits.minYawOffsetDeg),
        maxYawOffset: T.MathUtils.degToRad(preset.lookLimits.maxYawOffsetDeg),
        minPitch: T.MathUtils.degToRad(preset.lookLimits.minPitchDeg),
        maxPitch: T.MathUtils.degToRad(preset.lookLimits.maxPitchDeg),
        originX: resolved.x,
        originZ: resolved.z,
      }
    } else {
      activeLookLimit = null
    }
    flyTo(
      {
        x: resolved.x,
        y: resolved.y,
        z: resolved.z,
        yaw: resolved.yaw,
        pitch: resolved.pitch,
        fov: targetFov,
        mode: targetMode,
        instant,
      },
      true,
    )
  }

  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        select(i, undefined, false)
        if (mobile.matches) setOpen(false)
      }),
  )

  if (modeBtn) {
    modeBtn.onclick = () => {
      cancelTransition()
      setMode(mode === 'flight' ? 'walk' : 'flight')
    }
  }

  function openStreet() {
    const side = sideView(location.hash)
    if (side) {
      select(2, side, true, 'walk')
      setOpen(false)
      return true
    }
    const anneView = /^#anne(?:-(\d{1,4})-(\d{1,3}))?$/.exec(location.hash)
    if (anneView) {
      const p = onAnne(Math.min(1061, Number(anneView[1] ?? 6)))
      const bearing = T.MathUtils.degToRad(Number(anneView[2] ?? 300.52))
      select(
        2,
        [p.x, p.y, 1.79, p.x + 30 * Math.sin(bearing), p.y - 30 * Math.cos(bearing), height(p.x, p.y) + 2.83],
        true,
        'walk',
      )
      setOpen(false)
      return true
    }
    if (location.hash === '#buffels') {
      const p = onBuffels(62, -0.89),
        t = onBuffels(106, -7)
      select(2, [p.x, p.y, 1.79, t.x, t.y, height(t.x, t.y) + 1.92], true, 'walk')
      setOpen(false)
      return true
    }
    if (location.hash === '#hangklip') {
      const p = atStation(93, -1.5),
        t = atStation(127, 1.5)
      select(2, [p.x, p.y, 1.82, t.x, t.y, height(t.x, t.y) + 1.82], true, 'walk')
      setOpen(false)
      return true
    }
    if (location.hash === '#zandra') {
      select(2, [853, -57, 63, 936, -119, height(936, -119)], true, 'flight')
      setOpen(false)
      return true
    }
    const index = villageViews.findIndex(([name]) => name === location.hash.slice(1))
    if (index >= 0) {
      select(2, street(index), true, 'walk')
      setOpen(false)
      if (slider) {
        slider.value = '16'
        slider.dispatchEvent(new Event('input'))
      } else {
        options?.onSetSunAngle?.(16)
      }
      return true
    }
    return false
  }

  select(0, undefined, true)
  const slider = document.querySelector<HTMLInputElement>('#elevation')
  if (slider) {
    slider.oninput = () => {
      const out = document.querySelector('output')
      if (out) out.value = slider.value + '°'
      slider.style.setProperty('--sun', ((+slider.value - 3) / 29) * 100 + '%')
      setSun(+slider.value)
    }
  }
  const toggle = document.querySelector<HTMLButtonElement>('#toggle')!
  const tray = document.querySelector<HTMLElement>('#tray')!
  function setOpen(open: boolean) {
    tray.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
  }
  setOpen(!mobile.matches)
  const hasDeepLink = openStreet()
  let openingPrepared = false

  // Position slightly offset before warm-up render so the scenic reveal drifts gently into the resting vista.
  function prepareOpeningReveal() {
    if (hasDeepLink || reducedMotion.matches) return
    const [x, z, y, tx, tz, ty] = presets[0].pose
    const prePose = [x + 38, z - 26, y + 18, tx, tz, ty]
    const resolved = resolvePose(prePose, 'flight')
    camera.position.set(resolved.x, resolved.y, resolved.z)
    angles.set(resolved.pitch, resolved.yaw, 0, 'YXZ')
    camera.quaternion.setFromEuler(angles)
    openingPrepared = true
  }

  function startOpeningReveal() {
    if (!openingPrepared || hasDeepLink || reducedMotion.matches) return
    openingPrepared = false
    const resolved = resolvePose(presets[0].pose, 'flight')
    flyTo(
      {
        x: resolved.x,
        y: resolved.y,
        z: resolved.z,
        yaw: resolved.yaw,
        pitch: resolved.pitch,
        fov: presets[0].fov,
        mode: 'flight',
        duration: 1.65,
        easing: 'out',
        arc: 0,
      },
      true,
    )
  }
  window.addEventListener('hashchange', openStreet)
  toggle.onclick = () => setOpen(tray.hidden)
  const expandBtn = document.getElementById('expand')
  if (expandBtn) {
    expandBtn.onclick = () =>
      document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
  }

  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'Space', 'ShiftLeft', 'ShiftRight'])

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return
    if (e.code.startsWith('Digit') && +e.key >= 1 && +e.key <= buttons.length) {
      select(+e.key - 1, undefined, false)
      return
    }
    if (e.code === 'KeyG' && !e.repeat) {
      cancelTransition()
      setMode(mode === 'flight' ? 'walk' : 'flight')
      return
    }
    if (e.code === 'KeyC' && !e.repeat) {
      options?.onToggleCompass?.()
      return
    }
    if (e.code === 'KeyM' && !e.repeat) {
      options?.onToggleAudio?.()
      return
    }
    if (movementKeys.has(e.code)) {
      cancelTransition()
    }
    if (e.code === 'Space') e.preventDefault()
    keys.add(e.code)
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.onblur = () => {
    keys.clear()
    touch.stop()
  }
  canvas.onwheel = (e) => {
    cancelTransition()
    if (mode === 'walk') return
    speedTrim = T.MathUtils.clamp(speedTrim * Math.exp(-e.deltaY * 0.0014), 0.35, 2.5)
    const agl = Math.max(0, camera.position.y - Math.max(0, height(camera.position.x, camera.position.z)))
    const effective = Math.min(FLIGHT_MAX_SPEED, adaptiveFlightSpeed(agl) * speedTrim)
    showToast(Math.round(effective) + ' m/s')
  }
  const compass = document.querySelector<HTMLElement>('#compass')
  const down = (code: string) => Number(keys.has(code))

  const tick = (dt: number) => {
    const p = camera.position

    if (transition) {
      transition.elapsed += dt
      const rawT = Math.min(1, transition.elapsed / transition.duration)
      const u = transition.easing === 'out' ? easeOutCubic(rawT) : easeInOutCubic(rawT)
      const nx = T.MathUtils.lerp(transition.fromX, transition.toX, u)
      const nz = T.MathUtils.lerp(transition.fromZ, transition.toZ, u)
      const arcLift = transition.arc * Math.sin(Math.PI * u)
      const baseY = T.MathUtils.lerp(transition.fromY, transition.toY, u) + arcLift
      const minY = groundAt(nx, nz) + (transition.targetMode === 'walk' && rawT > 0.85 ? EYE_HEIGHT : 1.8)
      p.set(nx, T.MathUtils.clamp(baseY, minY, ceiling), nz)
      boundary.constrain(p)
      coast.constrain(p)

      angles.y = transition.fromYaw + transition.deltaYaw * u
      angles.x = T.MathUtils.lerp(transition.fromPitch, transition.toPitch, u)
      camera.quaternion.setFromEuler(angles)

      const nextFov = T.MathUtils.lerp(transition.fromFov, transition.toFov, u)
      if (Math.abs(camera.fov - nextFov) > 0.02) {
        camera.fov = nextFov
        camera.updateProjectionMatrix()
      }

      if (rawT >= 1) {
        const finalMode = transition.targetMode
        const finalFov = transition.toFov
        transition = null
        if (camera.fov !== finalFov) {
          camera.fov = finalFov
          camera.updateProjectionMatrix()
        }
        setMode(finalMode, false)
        options?.onModeChange?.(mode)
      }
    } else if (mode === 'walk') {
      camera.quaternion.setFromEuler(angles)
      const strafe = down('KeyD') - down('KeyA')
      const forward = down('KeyW') - down('KeyS')
      const sinY = Math.sin(angles.y)
      const cosY = Math.cos(angles.y)
      // Forward is (-sinY, -cosY); right is (cosY, -sinY).
      moveVec.set(-sinY * forward + cosY * strafe, 0, -cosY * forward - sinY * strafe)
      const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight')
      const walkSpeed = sprinting ? SPRINT_SPEED : WALK_SPEED
      if (moveVec.lengthSq() > 0) moveVec.normalize().multiplyScalar(walkSpeed)
      touch.advance(moveVec, dt, EYE_HEIGHT)
      moveVec.y = 0
      velocity.lerp(moveVec, 1 - Math.exp(-dt * 12))
      velocity.y = 0
      p.x += velocity.x * dt
      p.z += velocity.z * dt
      boundary.constrain(p, velocity)
      coast.constrain(p, velocity)
      surface.resolveBuildings(p, velocity)
      const targetY = Math.min(ceiling, groundAt(p.x, p.z) + EYE_HEIGHT)
      p.y += (targetY - p.y) * (1 - Math.exp(-dt * 14))
      if (p.y < targetY - 0.25) p.y = targetY - 0.25
    } else {
      if (activeLookLimit && Math.hypot(p.x - activeLookLimit.originX, p.z - activeLookLimit.originZ) > 120) {
        activeLookLimit = null
      }
      clampActiveLook()
      camera.quaternion.setFromEuler(angles)
      const agl = Math.max(0, p.y - Math.max(0, height(p.x, p.z)))
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? FLIGHT_BOOST_MULTIPLIER : 1.0
      const flightSpeed = Math.min(FLIGHT_MAX_SPEED, adaptiveFlightSpeed(agl) * speedTrim * boost)
      moveVec
        .set(down('KeyD') - down('KeyA'), 0, down('KeyS') - down('KeyW'))
        .applyQuaternion(camera.quaternion)
      moveVec.y += down('KeyE') + down('Space') - down('KeyQ')
      if (moveVec.lengthSq() > 0) moveVec.normalize().multiplyScalar(flightSpeed)
      touch.advance(moveVec, dt, agl)
      velocity.lerp(moveVec, 1 - Math.exp(-dt * 7))
      p.addScaledVector(velocity, dt)
      boundary.constrain(p, velocity)
      coast.constrain(p, velocity)
      if (p.y >= ceiling && velocity.y > 0) velocity.y = 0
      p.y = T.MathUtils.clamp(p.y, Math.max(0, height(p.x, p.z)) + FLIGHT_MIN_CLEARANCE, ceiling)
    }

    if (compass) compass.style.transform = 'rotate(' + angles.y + 'rad)'

    if (options?.onCameraUpdate) {
      camState.x = p.x
      camState.y = p.y
      camState.z = p.z
      camState.yaw = angles.y
      camState.pitch = angles.x
      camState.mode = mode
      options.onCameraUpdate(camState)
    }
  }

  return Object.assign(tick, {
    flyTo,
    setMode,
    getMode: () => mode,
    jumpToLandmark: (index: number) => select(index, undefined, false),
    cancelTransition,
    prepareOpeningReveal,
    startOpeningReveal,
    presets,
  })
}
