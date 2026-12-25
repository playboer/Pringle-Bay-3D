import * as T from 'three'
import './style.css'
import { asset } from './assets'
import { buildField, coastDistance, ground, height } from './terrain/land'
import { fitOutcrops } from './terrain/outcrops'
import { strandline } from './terrain/wrack'
import { palette, environment, getSouthAfricaTime } from './materials/world'
import { settlement } from './village/build'
import { r44Boundary } from './controls/r44Boundary'
import { coastalLimit } from './controls/coastalLimit'
import { flight } from './controls/flight'
import { pipeline } from './postprocessing/pipeline'
import { StreetMinimapHUD } from './ui/StreetMinimapHUD'
import { CompassRibbonHUD } from './ui/CompassRibbonHUD'
import { AboutModalController, initAboutModal } from './ui/AboutModal'
import { AmbientAudio } from './audio/AmbientAudio'
import { createPringleBayWildlife, loadBaboonAsset } from './wildlife/PringleBayWildlife'

// Yield to the browser compositor so the loading progress bar repaints smoothly between heavy sync stages.
const nextPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => window.setTimeout(resolve, 0))
  })

// Optional URL query ?time=HH:MM (SAST) for previewing night/day; defaults to live GMT+2 South Africa time.
function parseTimeOverride() {
  const param = new URLSearchParams(location.search).get('time')
  if (!param) return undefined
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(param.trim())
  if (!m) return undefined
  const h = Number(m[1]),
    min = Number(m[2] ?? 0)
  if (!Number.isFinite(h) || !Number.isFinite(min) || h > 24 || min > 59) return undefined
  return h + min / 60
}

function createLoader() {
  const overlay = document.getElementById('load')
  const bar = document.getElementById('load-bar')
  const status = document.getElementById('load-status') ?? overlay?.querySelector('small') ?? null
  let current = 4

  function set(percent: number, label: string) {
    current = Math.max(current, Math.min(100, percent))
    if (bar) bar.style.width = current + '%'
    if (status) status.textContent = label
  }

  function reveal() {
    if (!overlay || overlay.classList.contains('fade-out')) return
    set(100, 'Welcome to Pringle Bay')
    overlay.classList.add('fade-out')
    let removed = false
    const cleanup = () => {
      if (removed) return
      removed = true
      overlay.remove()
    }
    overlay.addEventListener('transitionend', cleanup, { once: true })
    window.setTimeout(cleanup, 1000)
  }

  return { set, reveal }
}

async function main() {
  const loader = createLoader()
  loader.set(8, 'Loading elevation & coastal textures')

  const canvas = document.querySelector('canvas')!
  const renderer = new T.WebGLRenderer({ canvas, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.91
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(55, 1, 0.24, 17500)

  let loadedAssets = 0
  const bumpAsset = (label: string) => {
    loadedAssets++
    loader.set(8 + loadedAssets * 7, label)
  }

  const [maps, , osm] = await Promise.all([
    palette(renderer).then((res) => {
      bumpAsset('Loaded coastal sky & textures')
      return res
    }),
    buildField().then((res) => {
      bumpAsset('Parsed DEM elevation grid')
      return res
    }),
    fetch(asset('terrain/pringle_bay_osm.geojson'))
      .then((r) => r.json())
      .then((res) => {
        bumpAsset('Loaded OpenStreetMap village data')
        return res
      }),
  ])

  loader.set(34, 'Preparing sky, ocean & lighting')
  await nextPaint()
  const boundary = r44Boundary(osm.features)
  const air = environment(scene, renderer, maps, boundary)

  const clockEl = document.getElementById('clock-hud')
  let lastClockText = ''
  const updateClockHUD = (sastHour: number) => {
    if (!clockEl) return
    const gmtHour = ((sastHour - 2) % 24 + 24) % 24
    const fmt = (h: number) => {
      const totalMin = Math.floor(h * 60 + 0.0001) % (24 * 60)
      return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`
    }
    const text = `${fmt(gmtHour)} GMT · ${fmt(sastHour)} SAST`
    if (text !== lastClockText) {
      lastClockText = text
      clockEl.textContent = text
    }
  }

  const overrideHour = parseTimeOverride()
  const applyLiveSouthAfricaClock = () => {
    const sast = getSouthAfricaTime(new Date(), overrideHour)
    air.setAtmosphere(sast.hour, sast.weather, sast.dayOfYear)
    updateClockHUD(sast.hour)
    return sast
  }
  let currentSast = applyLiveSouthAfricaClock()

  loader.set(50, 'Building village, roads & fynbos')
  await nextPaint()
  const village = settlement(scene, maps, osm.features)

  loader.set(70, 'Sculpting terrain & shoreline')
  await nextPaint()
  // Preserve every seeded placement before refining the exposed slopes.
  const terrain = ground(scene, maps.standard('ground', { roughness: 0.94, flatShading: false }))
  air.stitch(terrain)
  const bedrock = maps.standard('ground', { roughness: 0.9, flatShading: false })
  Object.assign(bedrock, { defines: { STANDARD: '', UPLAND_SLAB: 1 } })
  fitOutcrops(scene, bedrock)
  strandline(scene, maps)
  const coast = coastalLimit(scene.userData.exposedCoast)
  const terrainMesh =
    scene.children.find((m): m is T.Mesh => m instanceof T.Mesh && m.geometry === terrain) ?? null
  const baboonAsset = await loadBaboonAsset()
  const wildlife = createPringleBayWildlife({
    scene,
    terrainMesh,
    colliders: village.colliders,
    roads: village.roads,
    boundary,
    riverBank: village.riverBank,
    baboonAsset,
  })
  scene.userData.wildlife = wildlife

  loader.set(84, 'Preparing navigation & coastal audio')
  await nextPaint()
  const compassRibbon = new CompassRibbonHUD(document.getElementById('bottom-bar') ?? document.body)
  const aboutModal: AboutModalController = initAboutModal(
    document.getElementById('about-toggle') as HTMLButtonElement | null,
  )
  const audio = new AmbientAudio(document.getElementById('audio-toggle') as HTMLButtonElement | null)
  scene.userData.aboutModal = aboutModal
  scene.userData.audio = audio
  scene.userData.atmosphere = air

  let teleport: ((target: { x: number; z: number; yaw?: number }) => void) | undefined
  const minimap = new StreetMinimapHUD({
    roads: village.roads,
    onTeleport: (target) => teleport?.(target),
  })
  const move = flight(
    camera,
    canvas,
    boundary,
    coast,
    (e) => {
      air.illuminate(e)
      renderer.shadowMap.needsUpdate = true
    },
    {
      roads: village.roads,
      colliders: village.colliders,
      onCameraUpdate: (state) => {
        minimap.update(state, state.yaw)
        compassRibbon.update(state, state.yaw)
        audio.update(
          state.x,
          state.y,
          state.z,
          height(state.x, state.z),
          coastDistance(state.x, state.z),
          village.riverBank(state.x, state.z),
          currentSast.weather,
        )
      },
      onToggleCompass: () => compassRibbon.toggle(),
      onToggleAudio: () => audio.toggle(),
    },
  )
  teleport = (target) => {
    move.flyTo({
      x: target.x,
      z: target.z,
      yaw: target.yaw,
      mode: move.getMode(),
    })
  }
  const fx = pipeline(renderer, scene, camera)
  move.prepareOpeningReveal()

  // Warm up WebGL shaders, shadow maps, and initial instanced batches behind the overlay (zero pop-in).
  loader.set(93, 'Compiling shaders & warming scene')
  await nextPaint()
  move(0)
  village(camera.position)
  air.tick(camera.position, 0)
  renderer.compile(scene, camera)
  fx(0)
  await nextPaint()
  fx(0)

  // Keep sky & GMT/SAST clock synced to live South Africa time.
  let lastClockSyncMs = performance.now()

  const timer = new T.Clock()
  move.startOpeningReveal()
  loader.reveal()

  function frame() {
    const dt = Math.min(0.1, timer.getDelta())
    const nowMs = performance.now()
    if (overrideHour === undefined && nowMs - lastClockSyncMs > 10000) {
      lastClockSyncMs = nowMs
      currentSast = applyLiveSouthAfricaClock()
    }
    move(dt)
    wildlife.update(dt)
    village(camera.position)
    air.tick(camera.position, timer.elapsedTime)
    fx(dt)
    requestAnimationFrame(frame)
  }
  frame()
}
main().catch((e) => {
  console.error(e)
  const msg = document.querySelector('#load small')
  if (msg) msg.textContent = 'Unable to start the landscape. Check WebGL2 and reload.'
})
