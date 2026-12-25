import type { WeatherPreset } from '../materials/world'
import { asset } from '../assets'

export type AudioSampleInput = {
  x: number
  y: number
  z: number
  terrainY: number
  coastDist: number
  riverBankDist: number
  weather: WeatherPreset
}

export type AudioLevels = {
  surf: number
  wind: number
  birds: number
  town: number
  enabled: boolean
}

// Projected world-metre centreline of the Buffels River & floodplain wetland.
const BUFFELS_RIVER_LINE: readonly [number, number][] = [
  [1128, -1022],
  [1029, -921],
  [882, -802],
  [784, -749],
  [666, -715],
  [547, -745],
  [469, -838],
  [310, -895],
  [193, -922],
  [20, -985],
  [-138, -1037],
]

// Pringle Bay Town Center commercial hub (Central Road / Peak Road / Pass Road shops).
const TOWN_CENTER_X = 18
const TOWN_CENTER_Z = 272

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

function distanceToBuffelsFloodplain(x: number, z: number) {
  let bestD2 = Infinity
  for (let i = 1; i < BUFFELS_RIVER_LINE.length; i++) {
    const [ax, az] = BUFFELS_RIVER_LINE[i - 1]
    const [bx, bz] = BUFFELS_RIVER_LINE[i]
    const dx = bx - ax
    const dz = bz - az
    const len2 = dx * dx + dz * dz
    let t = ((x - ax) * dx + (z - az) * dz) / len2
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const px = ax + dx * t - x
    const pz = az + dz * t - z
    const d2 = px * px + pz * pz
    if (d2 < bestD2) bestD2 = d2
  }
  return Math.sqrt(bestD2)
}

// Create a properly normalized seamless stereo noise buffer (pink or brighter) with zero loop seam.
function createNoiseBuffer(ctx: AudioContext, brightness: number) {
  const seconds = 6
  const length = Math.floor(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  const fadeSamples = Math.floor(ctx.sampleRate * 0.45)

  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch)
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0
    const raw = new Float32Array(length + fadeSamples)
    let peak = 0.001
    for (let i = 0; i < raw.length; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.18
      b6 = white * 0.115926
      const sample = pink * (1 - brightness) + white * brightness
      raw[i] = sample
      const abs = Math.abs(sample)
      if (abs > peak) peak = abs
    }
    const norm = 0.92 / peak
    for (let i = 0; i < length; i++) {
      if (i < fadeSamples) {
        const t = i / fadeSamples
        out[i] = (raw[i] * t + raw[length + i] * (1 - t)) * norm
      } else {
        out[i] = raw[i] * norm
      }
    }
  }
  return buffer
}

export class AmbientAudio {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private surfLowGain: GainNode | null = null
  private surfLowFilter: BiquadFilterNode | null = null
  private surfFoamGain: GainNode | null = null
  private surfFoamFilter: BiquadFilterNode | null = null
  private windGain: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private birdBusGain: GainNode | null = null
  private birdInput: AudioNode | null = null
  private townBusGain: GainNode | null = null
  private townFilter: BiquadFilterNode | null = null
  private townSource: AudioBufferSourceNode | null = null
  private townLoading = false

  private enabled = false
  private lastUpdateMs = 0
  private birdTimer: number | null = null
  private birdLevel = 0
  private lastSpecies = -1

  private readonly levels: AudioLevels = { surf: 0, wind: 0, birds: 0, town: 0, enabled: false }
  private readonly lastSample: AudioSampleInput = {
    x: 0,
    y: 100,
    z: 0,
    terrainY: 10,
    coastDist: 500,
    riverBankDist: Infinity,
    weather: 'clear',
  }

  private readonly toggleBtn: HTMLButtonElement | null

  constructor(toggleBtn: HTMLButtonElement | null = null) {
    this.toggleBtn = toggleBtn
    this.syncButton()
    if (this.toggleBtn) {
      this.toggleBtn.onclick = () => this.toggle()
    }
  }

  public isEnabled() {
    return this.enabled
  }

  public getLevels(): AudioLevels {
    this.levels.enabled = this.enabled
    return this.levels
  }

  private syncButton() {
    if (!this.toggleBtn) return
    this.toggleBtn.setAttribute('aria-pressed', String(this.enabled))
    this.toggleBtn.dataset.muted = String(!this.enabled)
    this.toggleBtn.title = this.enabled ? 'Mute ambient audio (M)' : 'Enable ambient coastal audio (M)'
  }

  private initGraph() {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    this.ctx = ctx

    const pinkNoise = createNoiseBuffer(ctx, 0.06)
    const brightNoise = createNoiseBuffer(ctx, 0.42)

    const master = ctx.createGain()
    master.gain.setValueAtTime(0.0001, ctx.currentTime)
    master.connect(ctx.destination)
    this.masterGain = master

    // --- Layer 1: Dual-band Ocean Surf (deep Atlantic swell + breaking foam swash) ---
    const surfLowSrc = ctx.createBufferSource()
    surfLowSrc.buffer = pinkNoise
    surfLowSrc.loop = true

    const surfLowFilter = ctx.createBiquadFilter()
    surfLowFilter.type = 'lowpass'
    surfLowFilter.frequency.setValueAtTime(260, ctx.currentTime)
    surfLowFilter.Q.setValueAtTime(0.7, ctx.currentTime)

    const surfSwellMod = ctx.createGain()
    surfSwellMod.gain.setValueAtTime(0.72, ctx.currentTime)

    const surfLowGain = ctx.createGain()
    surfLowGain.gain.setValueAtTime(0.0001, ctx.currentTime)

    const surfFoamSrc = ctx.createBufferSource()
    surfFoamSrc.buffer = brightNoise
    surfFoamSrc.loop = true

    const surfFoamFilter = ctx.createBiquadFilter()
    surfFoamFilter.type = 'bandpass'
    surfFoamFilter.frequency.setValueAtTime(1050, ctx.currentTime)
    surfFoamFilter.Q.setValueAtTime(0.55, ctx.currentTime)

    const surfFoamMod = ctx.createGain()
    surfFoamMod.gain.setValueAtTime(0.58, ctx.currentTime)

    const surfFoamGain = ctx.createGain()
    surfFoamGain.gain.setValueAtTime(0.0001, ctx.currentTime)

    const lfoWave = ctx.createOscillator()
    lfoWave.type = 'sine'
    lfoWave.frequency.setValueAtTime(0.11, ctx.currentTime)
    const lfoWaveLow = ctx.createGain()
    lfoWaveLow.gain.setValueAtTime(0.24, ctx.currentTime)
    const lfoWaveFoam = ctx.createGain()
    lfoWaveFoam.gain.setValueAtTime(0.36, ctx.currentTime)
    const lfoWaveFreq = ctx.createGain()
    lfoWaveFreq.gain.setValueAtTime(340, ctx.currentTime)
    lfoWave.connect(lfoWaveLow).connect(surfSwellMod.gain)
    lfoWave.connect(lfoWaveFoam).connect(surfFoamMod.gain)
    lfoWave.connect(lfoWaveFreq).connect(surfFoamFilter.frequency)

    const lfoSet = ctx.createOscillator()
    lfoSet.type = 'sine'
    lfoSet.frequency.setValueAtTime(0.066, ctx.currentTime)
    const lfoSetAmp = ctx.createGain()
    lfoSetAmp.gain.setValueAtTime(0.14, ctx.currentTime)
    lfoSet.connect(lfoSetAmp).connect(surfFoamMod.gain)

    surfLowSrc.connect(surfLowFilter).connect(surfSwellMod).connect(surfLowGain).connect(master)
    surfFoamSrc.connect(surfFoamFilter).connect(surfFoamMod).connect(surfFoamGain).connect(master)
    surfLowSrc.start(0, 0)
    surfFoamSrc.start(0, 0.8)
    lfoWave.start()
    lfoSet.start()
    this.surfLowFilter = surfLowFilter
    this.surfLowGain = surfLowGain
    this.surfFoamFilter = surfFoamFilter
    this.surfFoamGain = surfFoamGain

    // --- Layer 2: Coastal Wind (bandpass + lowpass rising with altitude & Cape Hangklip / SE) ---
    const windSrc = ctx.createBufferSource()
    windSrc.buffer = pinkNoise
    windSrc.loop = true

    const windFilter = ctx.createBiquadFilter()
    windFilter.type = 'bandpass'
    windFilter.frequency.setValueAtTime(320, ctx.currentTime)
    windFilter.Q.setValueAtTime(0.72, ctx.currentTime)

    const windSmooth = ctx.createBiquadFilter()
    windSmooth.type = 'lowpass'
    windSmooth.frequency.setValueAtTime(1600, ctx.currentTime)

    const windGustMod = ctx.createGain()
    windGustMod.gain.setValueAtTime(0.82, ctx.currentTime)

    const windGain = ctx.createGain()
    windGain.gain.setValueAtTime(0.0001, ctx.currentTime)

    const gustLfo = ctx.createOscillator()
    gustLfo.type = 'sine'
    gustLfo.frequency.setValueAtTime(0.082, ctx.currentTime)
    const gustDepth = ctx.createGain()
    gustDepth.gain.setValueAtTime(0.18, ctx.currentTime)
    gustLfo.connect(gustDepth).connect(windGustMod.gain)

    windSrc.connect(windFilter).connect(windSmooth).connect(windGustMod).connect(windGain).connect(master)
    windSrc.start(0, 2.1)
    gustLfo.start()
    this.windFilter = windFilter
    this.windGain = windGain

    // --- Layer 3: Buffels Floodplain & Fynbos Birdsong Bus ---
    const birdFilter = ctx.createBiquadFilter()
    birdFilter.type = 'lowpass'
    birdFilter.frequency.setValueAtTime(5200, ctx.currentTime)

    const birdBusGain = ctx.createGain()
    birdBusGain.gain.setValueAtTime(0.0001, ctx.currentTime)
    birdFilter.connect(birdBusGain).connect(master)
    this.birdBusGain = birdBusGain
    this.birdInput = birdFilter

    // --- Layer 4: Town Center Real Coffee Shop Chatter (CC0 seamless loop, hum-filtered) ---
    const townHighpass = ctx.createBiquadFilter()
    townHighpass.type = 'highpass'
    townHighpass.frequency.setValueAtTime(185, ctx.currentTime)
    townHighpass.Q.setValueAtTime(0.7, ctx.currentTime)

    const townFilter = ctx.createBiquadFilter()
    townFilter.type = 'lowpass'
    townFilter.frequency.setValueAtTime(6800, ctx.currentTime)
    townFilter.Q.setValueAtTime(0.65, ctx.currentTime)

    const townBusGain = ctx.createGain()
    townBusGain.gain.setValueAtTime(0.0001, ctx.currentTime)
    townHighpass.connect(townFilter).connect(townBusGain).connect(master)
    this.townFilter = townFilter
    this.townBusGain = townBusGain

    void this.loadTownCafeLoop(ctx, townHighpass)
  }

  private async loadTownCafeLoop(ctx: AudioContext, destination: AudioNode) {
    if (this.townLoading || this.townSource) return
    this.townLoading = true
    try {
      const res = await fetch(asset('audio/town_cafe.mp3'))
      if (!res.ok) return
      const arr = await res.arrayBuffer()
      if (this.ctx !== ctx) return
      const decoded = await ctx.decodeAudioData(arr)
      if (this.ctx !== ctx) return
      const src = ctx.createBufferSource()
      src.buffer = decoded
      src.loop = true
      src.connect(destination)
      src.start(0)
      this.townSource = src
    } catch {
      // Fail silently if audio decoding is unavailable in headless environments
    } finally {
      this.townLoading = false
    }
  }

  private scheduleNextBird(immediate = false) {
    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer)
      this.birdTimer = null
    }
    if (!this.enabled) return
    const delayMs = immediate ? 260 + Math.random() * 320 : 950 + Math.random() * 2100
    this.birdTimer = window.setTimeout(() => {
      this.birdTimer = null
      if (!this.enabled) return
      if (this.ctx && this.ctx.state === 'running' && this.birdLevel > 0.04) {
        this.triggerBirdCall()
      }
      this.scheduleNextBird(false)
    }, delayMs)
  }

  private playToneNote(
    start: number,
    dur: number,
    f0: number,
    f1: number,
    amp: number,
    pan: number,
    type: OscillatorType = 'sine',
    vibHz = 0,
    vibDepth = 0,
  ) {
    if (!this.ctx || !this.birdInput) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(f0, start)
    osc.frequency.exponentialRampToValueAtTime(Math.max(120, f1), start + dur)

    if (vibHz > 0 && vibDepth > 0) {
      const vib = ctx.createOscillator()
      const vibG = ctx.createGain()
      vib.frequency.setValueAtTime(vibHz, start)
      vibG.gain.setValueAtTime(vibDepth, start)
      vib.connect(vibG).connect(osc.frequency)
      vib.start(start)
      vib.stop(start + dur + 0.03)
    }

    const env = ctx.createGain()
    const attack = Math.min(0.028, dur * 0.28)
    env.gain.setValueAtTime(0.0001, start)
    env.gain.linearRampToValueAtTime(amp, start + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur)

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.setValueAtTime(pan, start)
      osc.connect(env).connect(panner).connect(this.birdInput)
    } else {
      osc.connect(env).connect(this.birdInput)
    }
    osc.start(start)
    osc.stop(start + dur + 0.04)
  }

  private triggerBirdCall() {
    if (!this.ctx) return
    const now = this.ctx.currentTime + 0.02
    const pan = (Math.random() * 2 - 1) * 0.78
    const pitchScale = 0.92 + Math.random() * 0.16

    let species = Math.floor(Math.random() * 5)
    if (species === this.lastSpecies) species = (species + 1) % 5
    this.lastSpecies = species

    if (species === 0) {
      // Cape Robin-Chat: melodic 3-note rising-falling whistled phrase
      this.playToneNote(now, 0.14, 2150 * pitchScale, 2850 * pitchScale, 0.16, pan, 'sine', 14, 28)
      this.playToneNote(now + 0.17, 0.16, 3150 * pitchScale, 2450 * pitchScale, 0.17, pan, 'sine', 12, 24)
      this.playToneNote(now + 0.36, 0.2, 2600 * pitchScale, 3420 * pitchScale, 0.14, pan, 'sine', 16, 32)
    } else if (species === 1) {
      // Fynbos Sunbird: brisk sparkling 5-note high trill
      for (let i = 0; i < 5; i++) {
        const t = now + i * 0.068
        const base = (4100 - i * 210) * pitchScale
        this.playToneNote(t, 0.055, base, base * 0.84, 0.11, pan, 'sine')
      }
    } else if (species === 2) {
      // Wetland Warbler: bright double upward chirp
      this.playToneNote(now, 0.085, 2750 * pitchScale, 3850 * pitchScale, 0.15, pan, 'sine')
      this.playToneNote(now + 0.13, 0.095, 2900 * pitchScale, 4050 * pitchScale, 0.16, pan, 'sine')
    } else if (species === 3) {
      // Cape Weaver / Reed chatter: 3 warm chirps with slight triangle timbre
      for (let i = 0; i < 3; i++) {
        const t = now + i * 0.105
        const f0 = (1950 + i * 160) * pitchScale
        this.playToneNote(t, 0.075, f0, f0 * 1.24, 0.11, pan, 'triangle', 26, 55)
      }
    } else {
      // Soft Cape Turtle-Dove coo across the valley
      this.playToneNote(now, 0.24, 620 * pitchScale, 595 * pitchScale, 0.14, pan, 'sine', 7, 9)
      this.playToneNote(now + 0.3, 0.16, 590 * pitchScale, 560 * pitchScale, 0.11, pan, 'sine', 6, 7)
      this.playToneNote(now + 0.5, 0.28, 635 * pitchScale, 540 * pitchScale, 0.13, pan, 'sine', 7, 10)
    }
  }

  public setEnabled(next: boolean) {
    if (this.enabled === next) return
    this.enabled = next
    this.syncButton()

    if (next) {
      if (!this.ctx) this.initGraph()
      if (!this.ctx || !this.masterGain) return
      const startAudio = () => {
        if (!this.ctx || !this.masterGain || !this.enabled) return
        const now = this.ctx.currentTime
        this.masterGain.gain.setTargetAtTime(0.95, now, 0.22)
        this.applyParams(this.lastSample, true)
        this.scheduleNextBird(true)
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().then(startAudio)
      } else {
        startAudio()
      }
    } else {
      if (this.birdTimer !== null) {
        window.clearTimeout(this.birdTimer)
        this.birdTimer = null
      }
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.14)
      }
    }
  }

  public toggle() {
    this.setEnabled(!this.enabled)
  }

  public update(
    x: number,
    y: number,
    z: number,
    terrainY: number,
    coastDist: number,
    riverBankDist: number,
    weather: WeatherPreset,
    force = false,
  ) {
    this.lastSample.x = x
    this.lastSample.y = y
    this.lastSample.z = z
    this.lastSample.terrainY = terrainY
    this.lastSample.coastDist = coastDist
    this.lastSample.riverBankDist = riverBankDist
    this.lastSample.weather = weather

    const nowMs = performance.now()
    if (!force && nowMs - this.lastUpdateMs < 80) return
    this.lastUpdateMs = nowMs
    this.applyParams(this.lastSample, false)
  }

  private applyParams(s: AudioSampleInput, immediate: boolean) {
    const agl = Math.max(0, s.y - Math.max(0, s.terrainY))
    const isSE = s.weather === 'southeaster'
    const isOvercast = s.weather === 'overcast'

    // 4. Town Center real coffee shop chatter & laughter around Central / Peak / Pass Road shops.
    const townDist = Math.hypot(s.x - TOWN_CENTER_X, s.z - TOWN_CENTER_Z)
    const townProximity = 1 - smoothstep(55, 235, townDist)
    const townAltFade = 1 - smoothstep(10, 72, agl)
    const townMask = townProximity * townAltFade
    const townGainTarget = townMask * 0.68
    const townCutoff = 2200 + townProximity * 4800

    // 1. Ocean surf: rolling surf at the beach & shoreline, fading inland and high up.
    const shoreProximity = 1 - smoothstep(25, 580, s.coastDist)
    const surfAltFade = 1 - smoothstep(14, 240, agl)
    const surfWeather = isSE ? 1.18 : isOvercast ? 0.94 : 1.0
    const surfEnergy = shoreProximity * surfAltFade * surfWeather
    const surfLowLevel = surfEnergy * 0.62
    const surfFoamLevel = surfEnergy * 0.34
    const surfLowCutoff = 220 + shoreProximity * 220 + (isSE ? 65 : 0)
    const surfFoamCutoff = 820 + shoreProximity * 520 + (isSE ? 160 : 0)

    // 2. Coastal wind: soft at street level (ducked cleanly in Town Center so there's no background hum),
    // strong & open up at altitude / Cape Hangklip / Southeaster.
    const aglFactor = smoothstep(5, 200, agl)
    const ridgeFactor = smoothstep(55, 340, s.terrainY)
    const hangklipBoost = s.z > 850 ? smoothstep(850, 1650, s.z) * 0.24 : 0
    const windExposure = clamp01(aglFactor * 0.72 + ridgeFactor * 0.52 + hangklipBoost)
    const windBase = isSE ? 0.16 : isOvercast ? 0.065 : 0.048
    const townWindDuck = 1 - townMask * 0.92
    const windLevel = (windBase + windExposure * 0.38) * (isSE ? 1.38 : 1.0) * townWindDuck
    const windCutoff = 240 + windExposure * 520 + (isSE ? 165 : 0)

    // 3. Buffels Floodplain & coastal fynbos birdsong (silenced cleanly inside Town Center).
    const lineDist = distanceToBuffelsFloodplain(s.x, s.z)
    const effectiveFloodDist = Math.min(
      lineDist,
      Number.isFinite(s.riverBankDist) ? Math.max(0, s.riverBankDist) : Infinity,
    )
    const lowGround = 1 - smoothstep(14, 95, agl)
    const floodplainProximity = 1 - smoothstep(15, 320, effectiveFloodDist)
    const inlandFynbos =
      smoothstep(80, 210, s.coastDist) * (1 - smoothstep(80, 220, s.terrainY)) * (1 - smoothstep(10, 50, agl))
    const townBirdSilence = 1 - smoothstep(0.04, 0.25, townProximity)
    const birdGainTarget = lowGround * townBirdSilence * clamp01(floodplainProximity * 0.85 + inlandFynbos * 0.24)
    this.birdLevel = birdGainTarget

    this.levels.surf = surfLowLevel + surfFoamLevel
    this.levels.wind = windLevel
    this.levels.birds = birdGainTarget
    this.levels.town = townGainTarget

    if (
      !this.enabled ||
      !this.ctx ||
      !this.surfLowGain ||
      !this.surfLowFilter ||
      !this.surfFoamGain ||
      !this.surfFoamFilter ||
      !this.windGain ||
      !this.windFilter ||
      !this.birdBusGain ||
      !this.townBusGain ||
      !this.townFilter
    )
      return

    const now = this.ctx.currentTime
    const tc = immediate ? 0.16 : 0.28

    this.surfLowGain.gain.setTargetAtTime(Math.max(0.0001, surfLowLevel), now, tc)
    this.surfLowFilter.frequency.setTargetAtTime(surfLowCutoff, now, tc)
    this.surfFoamGain.gain.setTargetAtTime(Math.max(0.0001, surfFoamLevel), now, tc)
    this.surfFoamFilter.frequency.setTargetAtTime(surfFoamCutoff, now, tc)

    this.windGain.gain.setTargetAtTime(Math.max(0.0001, windLevel), now, tc)
    this.windFilter.frequency.setTargetAtTime(windCutoff, now, tc)

    this.birdBusGain.gain.setTargetAtTime(Math.max(0.0001, birdGainTarget), now, tc)
    this.townBusGain.gain.setTargetAtTime(Math.max(0.0001, townGainTarget), now, tc)
    this.townFilter.frequency.setTargetAtTime(townCutoff, now, tc)
  }

  public dispose() {
    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer)
      this.birdTimer = null
    }
    if (this.townSource) {
      try {
        this.townSource.stop()
      } catch {
        // Ignore if already stopped
      }
      this.townSource = null
    }
    if (this.ctx) {
      void this.ctx.close()
      this.ctx = null
    }
  }
}
