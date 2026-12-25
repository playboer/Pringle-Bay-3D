import { applyFinish } from './facades'
import { asset } from '../assets'
import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import air from '../shaders/air.glsl?raw'
import { aggregateMap } from './aggregate'
import roadShader from '../shaders/road.glsl?raw'
import shrub from '../shaders/shrub.glsl?raw'
import shelf from '../shaders/shelf.glsl?raw'
import { kogelberg } from './kogelberg'
import type { R44Boundary } from '../controls/r44Boundary'
import sky from '../shaders/sky.glsl?raw'
import cover from '../shaders/ground.glsl?raw'
import cliffs from '../shaders/cliffs.glsl?raw'
import { cliffMaps } from './cliffs'
import vertexShader from '../shaders/waves.vert.glsl?raw'
import water from '../shaders/waves.frag.glsl?raw'
import { surfMap, reliefMap, windField } from './foam'
import wake from '../shaders/wake.glsl?raw'
import swash from '../shaders/swash.glsl?raw'
import sandstone from '../shaders/sandstone.glsl?raw'
import { beachEnd } from '../terrain/southernShore'
import { riverUV } from '../terrain/buffels'
import { dem, elevationMeters, field, landField, surfaceUV } from '../terrain/land'
import { noise } from '../terrain/geography'
import { coastalPalette } from './coastalPalette'
function turbulence() {
  const bytes = new Uint8Array(512 * 512 * 4)
  for (let j = 0, k = 0; j < 512; j++)
    for (let i = 0; i < 512; i++) {
      for (let m = 0; m < 3; m++) {
        let sum = 0
        for (let f = 4; f <= 256; f *= 2) {
          const x = (i / 512) * f,
            z = (j / 512) * f
          const nx = Math.min(1, f - x),
            nz = Math.min(1, f - z)
          const sample = (u: number, v: number) => noise(u + m * 59, v + 17 * m)
          sum +=
            (sample(x, z) * nx * nz +
              sample(x - f, z) * (1 - nx) * nz +
              sample(x, z - f) * nx * (1 - nz) +
              sample(x - f, z - f) * (1 - nx) * (1 - nz)) *
            Math.pow(4 / f, 0.54)
        }
        bytes[k++] = Math.max(0, Math.min(255, 128 + sum * 66))
      }
      bytes[k++] = 255
    }
  const t = new T.DataTexture(bytes, 512, 512)
  t.generateMipmaps = true
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.needsUpdate = true
  return t
}
export async function palette(renderer: T.WebGLRenderer) {
  const loader = new T.TextureLoader()
  const map = async (name: string) => {
    const tex = await loader.loadAsync(asset(name + '.jpg'))
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 4
    tex.colorSpace = T.SRGBColorSpace
    return tex
  }
  const [skyMap, scrub, stone, sand, gravel] = await Promise.all([
    new HDRLoader().loadAsync(asset('sky.hdr')),
    map('scrub'),
    map('stone'),
    map('sand'),
    map('gravel'),
  ])
  const mountainMaps = cliffMaps(stone, renderer.capabilities.getMaxAnisotropy())
  const uniforms = {
    ...mountainMaps,
    sunDir: { value: new T.Vector3() },
    moonDir: { value: new T.Vector3(0.42, 0.56, -0.71).normalize() },
    clockTime: { value: 0 },
    fogDensity: { value: 1.0 },
    hazeBoost: { value: 0.0 },
    fogTint: { value: new T.Color(0.39, 0.48, 0.67) },
    fogSunTint: { value: new T.Color(1.13, 0.64, 0.29) },
    overcast: { value: 0.0 },
    skyWarmth: { value: 0.0 },
    duskFill: { value: 0.0 },
    night: { value: 0.0 },
    skyMap: { value: skyMap },
    weather: { value: turbulence() },
    aggregate: { value: aggregateMap() },
    dem: { value: dem },
    elevationMeters: { value: elevationMeters },
    surfMap: { value: surfMap() },
    stoneNormals: { value: reliefMap(stone) },
    rockWake: { value: new T.Texture() },
    beachEnd: { value: beachEnd },
    reefMap: { value: new T.Texture() },
    reefUV: { value: new T.Vector4() },
    wakeUV: { value: new T.Vector3() },
    surface: { value: field },
    riverMap: { value: new T.Texture() },
    riverUV: { value: riverUV },
    surfaceUV: { value: surfaceUV },
    gravel: { value: gravel },
    scrub: { value: scrub },
    stone: { value: stone },
    sand: { value: sand },
    streets: { value: new T.Texture() },
    coastalBeach: { value: new T.Color(coastalPalette.beach) },
    coastalWetSand: { value: new T.Color(coastalPalette.wetSand) },
    coastalFynbos: { value: new T.Color(coastalPalette.fynbos) },
    coastalRock: { value: new T.Color(coastalPalette.rock) },
    coastalRoad: { value: new T.Color(coastalPalette.road) },
  }
  function standard(kind: string, options: T.MeshStandardMaterialParameters = {}) {
    if (kind === 'plaster' && options.color === undefined)
      options = { color: coastalPalette.plaster, ...options }
    if (kind === 'roof' && options.color === undefined) options = { color: coastalPalette.roof, ...options }
    if (kind === 'glass' && options.color === undefined)
      options = { color: coastalPalette.accentBlue, ...options }
    if (kind === 'brick' && options.color === undefined) options = { color: coastalPalette.stone, ...options }
    const mat =
      kind === 'window'
        ? new T.MeshPhysicalMaterial({
            ...options,
            ior: 1.5,
            roughness: 0.04,
            metalness: 0,
            transparent: true,
            opacity: 0.8,
            depthWrite: false,
            envMapIntensity: 2.9,
          })
        : new T.MeshStandardMaterial(options)
    if (kind === 'rock') mat.name = 'Upland rock'
    mat.customProgramCacheKey = () => kind
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader =
        'varying vec3 worldP;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
        #include <project_vertex>
        #ifdef USE_INSTANCING
          worldP=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
        #else
          worldP=(modelMatrix*vec4(transformed,1.)).xyz;
        #endif`,
        )
      if (kind === 'leaf') {
        shader.vertexShader =
          'uniform float clockTime;\nvarying float plantY;\n' +
          shader.vertexShader
            .replace('#include <uv_vertex>', shrub + '\nplantY=position.y;')
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              {
                float hMask = max(0.0, position.y);
                float bend = hMask * hMask;
                #ifdef USE_INSTANCING
                  vec2 wRoot = instanceMatrix[3].xz;
                #else
                  vec2 wRoot = modelMatrix[3].xz;
                #endif
                float phase = dot(wRoot, vec2(0.09, 0.07)) + position.x * 1.5;
                float gust = 0.65 + 0.35 * sin(clockTime * 0.42 + dot(wRoot, vec2(0.014, 0.011)));
                float sway = (sin(clockTime * 1.65 + phase) * 0.038 + sin(clockTime * 3.4 + phase * 2.1) * 0.011) * gust;
                transformed.x += sway * bend;
                transformed.z += sway * 0.72 * bend;
              }`,
            )
        shader.fragmentShader = 'varying float plantY;\n' + shader.fragmentShader
      }
      const road = kind === 'asphalt' || kind === 'dust'
      const extra = road
        ? (kind === 'asphalt' ? '#define TAR\n' : '') + roadShader + '\n'
        : kind === 'ground'
          ? swash + wake + cliffs + '#define MOUNTAIN_TERRAIN\n' + cover + sky
          : kind === 'rock'
            ? swash + cover
            : kind === 'sandstone'
              ? sandstone
              : ''
      if (kind === 'ground') {
        Object.assign(shader.uniforms, { surface: { value: landField } })
        // Fade the finite PCF footprint into the baked western horizon.
        // Otherwise a long shadow can stop on the shadow camera's rectangle.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_begin>',
          T.ShaderChunk.lights_fragment_begin.replace(
            'directionalLightShadow.shadowIntensity,',
            'directionalLightShadow.shadowIntensity*(1.-smoothstep(.41,.499,max(abs(vDirectionalShadowCoord[i].x-.5),abs(vDirectionalShadowCoord[i].y-.5)))),',
          ),
        )
        shader.vertexShader =
          `
          attribute float mountain;
          attribute float horizon;
          varying float vMountain;
          varying float vHorizon;
        ` +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `
          #include <begin_vertex>
          vMountain=mountain;
          vHorizon=horizon;
        `,
          )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        if(channel>0.){
          vec3 eye=normalize(worldP-cameraPosition);
          vec2 wind=texture2D(weather,worldP.xz*.115+clockTime*vec2(.018,.007)).gb-.5;
          vec3 N=normalize(vec3(.086*wind.x,1.,.086*wind.y));
          vec3 ray=reflect(eye,N);
          float glaze=.016+.28*pow(1.-clamp(-dot(eye,N),0.,1.),4.);
          vec3 reflected=heavens(ray)*smoothstep(.01,.57,ray.y);
          vec3 tea=vec3(.009,.006,.004)*(.77+wind.x*.45);
          outgoingLight=mix(outgoingLight,tea+reflected*glaze,channel);
        }
        if(beachWeight>0.){
          vec3 eye=normalize(worldP-cameraPosition);
          vec2 waviness=texture2D(weather,worldP.xz*.19).gb-.5;
          vec2 filmSlope=waviness*.026+sandSlope.xz*.32;
          vec3 refl=reflect(eye,normalize(vec3(filmSlope.x,1.,filmSlope.y)));
          refl.y=abs(refl.y);
          float reflection=.045+.83*pow(clamp(1.+eye.y,0.,1.),3.7);
          float eclipse=rockReflection(worldP,refl);
          vec3 mirror=mix(heavens(refl)*.72,vec3(.028,.032,.042),eclipse);
          outgoingLight=mix(outgoingLight,mirror,reflection*film*beachWeight);
          outgoingLight*=1.-eclipse*.51*film*beachWeight;
          outgoingLight+=vec3(1.,.82,.59)*quartz*beachWeight*2.5*(1.-night*.92);
        }
        #include <opaque_fragment>`,
        )
      }
      if (kind === 'ground' || kind === 'rock')
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `
        #include <normal_fragment_maps>
        vec3 roughTex=texture2D(weather,worldP.xz*.093+worldP.y*.071).rgb-.5;
        #ifdef MOUNTAIN_TERRAIN
          normal=normalize(normal+roughTex*mix(.07,.53,smoothstep(3.,105.,worldP.y))*(1.-vMountain)+mat3(viewMatrix)*cliffSlope);
        #else
          normal=normalize(normal+roughTex*mix(.07,.53,smoothstep(3.,105.,worldP.y)));
        #endif`,
        )
      if (kind === 'ground')
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(mix(roughnessFactor,sandRough,beachWeight),rockRoughness,cliffWeight),.22,wetShelf);',
          )
          .replace(
            '#include <aomap_fragment>',
            '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=cliffAO;',
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            float westSun=smoothstep(.0,-.2,sunDir.x);
            float sunSlope=sunDir.y/max(.01,-sunDir.x);
            float ridgeShade=1.-vMountain*westSun*.91*smoothstep(sunSlope-.028,sunSlope+.028,vHorizon);
            reflectedLight.directDiffuse*=ridgeShade;
            reflectedLight.directSpecular*=ridgeShade;`,
          )
          .replace(
            '#include <clearcoat_normal_fragment_begin>',
            `
          if(beachWeight>0.)normal=normalize(normal+mat3(viewMatrix)*sandSlope*beachWeight);
          #include <clearcoat_normal_fragment_begin>`,
          )
      let albedo = 'diffuseColor.rgb*=.91+.18*cloud(worldP.xz*.22+worldP.y*.3);'
      if (road) {
        albedo =
          'RoadSample rs=roadAt(worldP.xz,vUv); diffuseColor.rgb=rs.tint;diffuseColor.a=rs.alpha;if(rs.alpha<.018)discard;'
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\nroughnessFactor=rs.rough;',
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
          #include <normal_fragment_maps>
          normal=normalize(normal+mat3(viewMatrix)*vec3(rs.slope.x,0.,rs.slope.y));`,
          )
          .replace(
            '#include <aomap_fragment>',
            '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=rs.ao;reflectedLight.indirectSpecular*=rs.ao;',
          )
      }
      if (kind === 'paver' || kind === 'verge' || kind === 'sandlot') {
        shader.fragmentShader = 'uniform sampler2D gravel; uniform sampler2D scrub;\n' + shader.fragmentShader
        albedo = `
          vec2 p=worldP.xz;
          float scatter=cloud(p*.057),grain=cloud(p*.83);
          float pebbles=texture2D(gravel,p*.52).r;
          vec2 border=min(vUv,1.-vUv);
        `
        if (kind === 'paver')
          albedo += `
          vec2 u=mat2(.708,.706,-.706,.708)*p*9.25;
          float flip=mod(floor(u.x)+floor(u.y),4.);
          vec2 loc=flip<2.?vec2(fract((u.x+floor(u.y))*.5),fract(u.y)):vec2(fract((u.y+floor(u.x))*.5),fract(u.x));
          vec2 crack=min(loc,1.-loc);
          float mortar=smoothstep(.009,.037,min(crack.x*2.,crack.y));
          float worn=cloud(floor(u)*.201);
          diffuseColor.rgb*=(.65+.47*worn+.38*(grain-.5)+.31*(scatter-.5))*
          mix(.54+.48*mortar,1.,smoothstep(9.,28.,length(vViewPosition)));
        `
        else
          albedo +=
            (kind === 'verge'
              ? `
          diffuseColor.rgb*=vec3(.8,1.16,.91)*(.29+texture2D(scrub,p*.225).r*2.6+grain*.32+scatter*.34);
        `
              : `
          diffuseColor.rgb*=.48+pebbles*1.92+.23*grain;
        `) +
            `
          diffuseColor.a=smoothstep(.01,.18,min(border.x,border.y)+.15*(scatter-.5)+.08*(grain-.5));
        `
      }
      if (kind === 'concrete') {
        shader.fragmentShader = 'uniform sampler2D gravel;\n' + shader.fragmentShader
        albedo = `
          vec2 q=worldP.xz+worldP.y*.42;
          vec3 grit=texture2D(gravel,q*.35).rgb;
          float grain=dot(grit,vec3(.33));
          float wear=.78+.38*cloud(q*.024)+.24*(cloud(q*.7)-.5);
          diffuseColor.rgb*=(.38+2.7*grain)*wear;
        `
      }
      if (kind === 'brick')
        albedo += `
        vec2 brick=worldP.xz*vec2(4.8,9.6);
        brick.x+=.5*mod(floor(brick.y),2.);
        vec2 edge=min(fract(brick),1.-fract(brick));
        float grout=smoothstep(0.,.049,min(edge.x,edge.y));
        diffuseColor.rgb*=mix(.76+grout*.26+(cloud(floor(brick)*.3)-.5)*.27,1.,smoothstep(6.,31.,length(vViewPosition)))*(.67+.57*cloud(worldP.xz*1.4));`
      if (kind === 'ground')
        albedo = 'diffuseColor.rgb=cover(worldP,normalize(inverseTransformDirection(vNormal,viewMatrix)));'
      if (kind === 'rock')
        albedo =
          'diffuseColor.rgb*=cliffMap(worldP*.34,normalize(inverseTransformDirection(vNormal,viewMatrix)))*3.3*(.5+.72*cloud(worldP.xz*.07));'
      if (kind === 'sandstone') {
        albedo =
          'StoneSample slab=strataAt(worldP,normalize(inverseTransformDirection(vNormal,viewMatrix))); diffuseColor.rgb*=slab.tint;'
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\nroughnessFactor=slab.rough;',
          )
          .replace(
            '#include <normal_fragment_maps>',
            '#include <normal_fragment_maps>\nnormal=normalize(normal+mat3(viewMatrix)*slab.slope);',
          )
          .replace(
            '#include <aomap_fragment>',
            '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=slab.cavity;',
          )
      }
      if (kind === 'window' || kind === 'carGlass') {
        shader.fragmentShader =
          'uniform sampler2D skyMap;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
          vec3 incident=normalize(worldP-cameraPosition);
          vec3 ray=reflect(incident,normalize(inverseTransformDirection(normal,viewMatrix)));
          float reflection=pow(1.-abs(dot(incident,normalize(inverseTransformDirection(normal,viewMatrix)))),3.);
          vec3 cloudLight=texture2D(skyMap,vec2(atan(ray.z,ray.x)*.15915+.5,.5+max(.02,ray.y)*.32)).rgb;
          vec3 low=vec3(.065,.082,.089)*(.53+cloud(ray.xz*2.2));
          vec3 skyLight=mix(low,cloudLight*vec3(.28,.37,.44),smoothstep(-.11,.18,ray.y+.17*cloud(ray.xz)))*(1.-night*.78);
          float lit=step(.44,fract(sin(dot(floor(worldP.xz*.35),vec2(127.1,311.7)))*43758.5453));
          vec3 warmPane=vec3(.62,.39,.14)*lit*night*.85;
          outgoingLight=mix(outgoingLight,skyLight,.47+.43*reflection)+warmPane;
          #include <opaque_fragment>`,
          )
      }
      if (['plaster', 'trim', 'roof', 'siding', 'stonewall', 'timber', 'sign'].includes(kind)) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        outgoingLight+=diffuseColor.rgb*vec3(.135,.156,.188)*(.77+.23*max(0.,inverseTransformDirection(normal,viewMatrix).y))*(1.-night*.88);
        #include <opaque_fragment>`,
        )
      }
      if (kind === 'glass') albedo = 'diffuseColor.rgb*=vec3(1.24,1.29,1.30)*(.75+.53*cloud(worldP.xz*.23));'
      if (kind === 'leaf') albedo += 'diffuseColor.rgb*=(.57+.86*plantY);'

      if (kind === 'leaf')
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <opaque_fragment>',
            `
          // Warm light transmitted through the thin tips of the sprays.
          float scatter=pow(max(0.,dot(normalize(worldP-cameraPosition),sunDir)),3.);
          outgoingLight+=diffuseColor.rgb*(.13+scatter*plantY*vec3(.64,.49,.27));
          #include <opaque_fragment>`,
          )
          .replace(
            '#include <normal_fragment_begin>',
            '#include <normal_fragment_begin>\nnormal=normalize(mat3(viewMatrix)*vec3(0.,.7,0.)+vNormal*.72);',
          )
      applyFinish(kind, shader)
      shader.fragmentShader = 'varying vec3 worldP;\n' + air + extra + shader.fragmentShader
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + albedo)
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight=atmosphere(outgoingLight,worldP);
          #ifdef MOUNTAIN_TERRAIN
            vec3 rayToRidge=worldP-cameraPosition;
            outgoingLight=mix(outgoingLight,heavens(normalize(rayToRidge)),smoothstep(5400.,10600.,length(rayToRidge)));
          #endif
          #include <opaque_fragment>`,
        )
    }
    if (['roof', 'asphalt', 'dust', 'paver', 'verge', 'sandlot'].includes(kind))
      Object.assign(mat, { defines: { USE_UV: '' } })
    return mat
  }
  return { standard, uniforms }
}
export type Palette = Awaited<ReturnType<typeof palette>>
export type WeatherPreset = 'clear' | 'southeaster' | 'overcast'
export type AtmosphereState = {
  hour: number
  weather: WeatherPreset
  elevationDeg: number
  azimuthDeg: number
}

// Southern Hemisphere solar geometry for Pringle Bay (~34.35° S).
const LAT_RAD = T.MathUtils.degToRad(-34.35)
const SIN_LAT = Math.sin(LAT_RAD)
const COS_LAT = Math.cos(LAT_RAD)

const nightFogColor = new T.Color(0.02, 0.032, 0.056)
const nightFogMoonColor = new T.Color(0.08, 0.12, 0.21)
const nightHemiSky = new T.Color(0.14, 0.21, 0.38)
const nightHemiGround = new T.Color(0.07, 0.09, 0.13)
const nightAmbientColor = new T.Color(0.12, 0.17, 0.28)

export type SastClockInfo = {
  hour: number
  dayOfYear: number
  weather: WeatherPreset
}

// Compute actual South Africa Standard Time (SAST = GMT+2 / UTC+2) and seasonal day-of-year.
export function getSouthAfricaTime(now = new Date(), overrideHour?: number): SastClockInfo {
  const sastMs = now.getTime() + 2 * 3600 * 1000
  const sast = new Date(sastMs)
  const hour =
    overrideHour !== undefined
      ? ((overrideHour % 24) + 24) % 24
      : sast.getUTCHours() + sast.getUTCMinutes() / 60 + sast.getUTCSeconds() / 3600
  const startOfYear = Date.UTC(sast.getUTCFullYear(), 0, 0)
  const dayOfYear = Math.max(1, Math.min(366, Math.floor((sastMs - startOfYear) / 86400000)))

  // Derive natural Pringle Bay coastal weather dynamically from SAST time & date.
  const daySeed = Math.sin(dayOfYear * 12.9898 + sast.getUTCFullYear() * 78.233) * 43758.5453
  const dayRand = daySeed - Math.floor(daySeed)
  let weather: WeatherPreset = 'clear'
  if (hour >= 12.5 && hour <= 17.5 && dayRand > 0.58) {
    weather = 'southeaster'
  } else if (hour >= 7 && hour <= 11 && dayRand < 0.22) {
    weather = 'overcast'
  }
  return { hour, dayOfYear, weather }
}

export function environment(
  scene: T.Scene,
  renderer: T.WebGLRenderer,
  { standard, uniforms }: Palette,
  boundary: R44Boundary,
) {
  const sun = new T.DirectionalLight(0xffdbab, 4)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(2048)
  sun.shadow.bias = -0.000041
  sun.shadow.normalBias = 0.19
  const hemi = new T.HemisphereLight(0x9cbaff, 0x756279, 0.63)
  const ambient = new T.AmbientLight(0x7c96b8, 0.06)
  scene.add(sun, sun.target, hemi, ambient)

  const initial = getSouthAfricaTime()
  let currentHour = initial.hour
  let currentWeather: WeatherPreset = initial.weather
  let currentDay = initial.dayOfYear

  const state: AtmosphereState = {
    hour: currentHour,
    weather: currentWeather,
    elevationDeg: 12,
    azimuthDeg: 270,
  }

  function applyAtmosphere(hour: number, weather: WeatherPreset, dayOfYear = currentDay) {
    currentHour = ((hour % 24) + 24) % 24
    currentWeather = weather
    currentDay = dayOfYear

    // Seasonal solar declination for Pringle Bay (~34.35° S).
    const declRad = T.MathUtils.degToRad(23.44 * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81)))
    const sinDecl = Math.sin(declRad)
    const cosDecl = Math.cos(declRad)

    // Hour angle H: negative morning (East +X), 0 solar noon (North -Z), positive afternoon (West -X).
    const hourAngle = T.MathUtils.degToRad((currentHour - 12) * 15)
    const sinH = Math.sin(hourAngle)
    const cosH = Math.cos(hourAngle)
    const east = -cosDecl * sinH
    const north = COS_LAT * sinDecl - SIN_LAT * cosDecl * cosH
    const up = SIN_LAT * sinDecl + COS_LAT * cosDecl * cosH

    const rawElDeg = T.MathUtils.radToDeg(Math.asin(T.MathUtils.clamp(up, -1, 1)))
    const azDeg = ((T.MathUtils.radToDeg(Math.atan2(east, north)) % 360) + 360) % 360

    // Moon travels gently across the northern/western sky at night for subtle silver rim lighting.
    const moonPhaseAngle = hourAngle + Math.PI * 0.82
    uniforms.moonDir.value
      .set(-0.62 * Math.sin(moonPhaseAngle), 0.52 + 0.16 * Math.cos(moonPhaseAngle), -0.58 * Math.cos(moonPhaseAngle) - 0.18)
      .normalize()

    const nightFactor = 1 - T.MathUtils.smoothstep(rawElDeg, -9.5, 1.5)
    const dusk = (1 - T.MathUtils.smoothstep(rawElDeg, -2.5, 9.5)) * (1 - nightFactor * 0.72)
    const dayEl = T.MathUtils.clamp(rawElDeg, 0, 80)
    const golden = 1 - T.MathUtils.smoothstep(dayEl, 6, 36)

    // Keep shadow directional vector smooth: sun by day/twilight, moon by night.
    const clampedUp = Math.max(0.055, up)
    uniforms.sunDir.value.set(east, clampedUp, -north).normalize()
    if (nightFactor > 0.5) {
      uniforms.sunDir.value.lerp(uniforms.moonDir.value, (nightFactor - 0.5) * 2).normalize()
    }

    const isSE = weather === 'southeaster'
    const isOvercast = weather === 'overcast'

    // Base sun color & intensity from dawn/dusk -> golden hour -> midday.
    let sunR = 1.0
    let sunG = T.MathUtils.lerp(0.95, 0.48, golden) - dusk * 0.12
    let sunB = T.MathUtils.lerp(0.88, 0.2, golden) - dusk * 0.08
    let sunInt = (1.35 + Math.pow(dayEl / 62, 0.72) * 5.0) * (1 - dusk * 0.62)

    if (isOvercast) {
      sunR = T.MathUtils.lerp(sunR, 0.86, 0.68)
      sunG = T.MathUtils.lerp(sunG, 0.9, 0.68)
      sunB = T.MathUtils.lerp(sunB, 0.96, 0.68)
      sunInt *= 0.38
      uniforms.overcast.value = 0.84 * (1 - nightFactor * 0.45)
      uniforms.fogDensity.value = 1.42
      uniforms.hazeBoost.value = 0.14
      uniforms.skyWarmth.value = 0.0
      uniforms.fogTint.value.setRGB(
        T.MathUtils.lerp(0.47, 0.24, dusk),
        T.MathUtils.lerp(0.52, 0.28, dusk),
        T.MathUtils.lerp(0.58, 0.36, dusk),
      )
      uniforms.fogSunTint.value.setRGB(
        T.MathUtils.lerp(0.56, 0.31, dusk),
        T.MathUtils.lerp(0.6, 0.33, dusk),
        T.MathUtils.lerp(0.64, 0.39, dusk),
      )
      sun.shadow.intensity = 0.44
      sun.shadow.bias = -0.000055
      hemi.color.setRGB(
        T.MathUtils.lerp(0.68, 0.36, dusk),
        T.MathUtils.lerp(0.74, 0.42, dusk),
        T.MathUtils.lerp(0.82, 0.56, dusk),
      )
      hemi.groundColor.setRGB(0.38, 0.39, 0.41)
      hemi.intensity = T.MathUtils.lerp(1.15, 0.72, dusk)
      ambient.color.setRGB(0.66, 0.73, 0.82)
      ambient.intensity = T.MathUtils.lerp(0.26, 0.22, dusk)
      scene.environmentIntensity = T.MathUtils.lerp(0.45, 0.28, dusk)
    } else if (isSE) {
      sunR = 1.0
      sunG = T.MathUtils.clamp(sunG + 0.04, 0.38, 0.96)
      sunB = T.MathUtils.clamp(sunB - 0.03, 0.14, 0.8)
      sunInt *= 0.88
      uniforms.overcast.value = 0.16
      uniforms.fogDensity.value = 1.65
      uniforms.hazeBoost.value = 0.34
      uniforms.skyWarmth.value = 0.72
      uniforms.fogTint.value.setRGB(
        T.MathUtils.lerp(0.58, 0.34, dusk),
        T.MathUtils.lerp(0.57, 0.32, dusk),
        T.MathUtils.lerp(0.61, 0.42, dusk),
      )
      uniforms.fogSunTint.value.setRGB(
        T.MathUtils.lerp(1.18, 0.76, dusk),
        T.MathUtils.lerp(0.79, 0.45, dusk),
        T.MathUtils.lerp(0.48, 0.28, dusk),
      )
      sun.shadow.intensity = 0.82
      sun.shadow.bias = -0.000046
      hemi.color.setRGB(
        T.MathUtils.lerp(0.72, 0.44, dusk),
        T.MathUtils.lerp(0.76, 0.46, dusk),
        T.MathUtils.lerp(0.86, 0.66, dusk),
      )
      hemi.groundColor.setRGB(0.48, 0.42, 0.41)
      hemi.intensity = T.MathUtils.lerp(0.76, 0.62, dusk)
      ambient.color.setRGB(0.64, 0.67, 0.76)
      ambient.intensity = T.MathUtils.lerp(0.11, 0.22, dusk)
      scene.environmentIntensity = T.MathUtils.lerp(0.36, 0.26, dusk)
    } else {
      uniforms.overcast.value = 0.0
      uniforms.fogDensity.value = T.MathUtils.lerp(0.92, 1.05, golden)
      uniforms.hazeBoost.value = 0.0
      uniforms.skyWarmth.value = golden * 0.18
      uniforms.fogTint.value.setRGB(
        T.MathUtils.lerp(0.43, 0.22, dusk),
        T.MathUtils.lerp(0.54, 0.27, dusk),
        T.MathUtils.lerp(0.74, 0.44, dusk),
      )
      uniforms.fogSunTint.value.setRGB(
        T.MathUtils.lerp(1.06, 0.78, dusk),
        T.MathUtils.lerp(0.72, 0.4, dusk),
        T.MathUtils.lerp(0.4, 0.25, dusk),
      )
      sun.shadow.intensity = T.MathUtils.lerp(1.0, 0.6, dusk)
      sun.shadow.bias = -0.000041 - (1 - Math.min(1, dayEl / 25)) * 0.000018
      hemi.color.setRGB(
        T.MathUtils.lerp(0.64, 0.38, dusk),
        T.MathUtils.lerp(0.76, 0.46, dusk),
        T.MathUtils.lerp(1.0, 0.72, dusk),
      )
      hemi.groundColor.setRGB(
        T.MathUtils.lerp(0.46, 0.3, dusk),
        T.MathUtils.lerp(0.4, 0.28, dusk),
        T.MathUtils.lerp(0.46, 0.38, dusk),
      )
      hemi.intensity = T.MathUtils.lerp(0.66, 0.62, dusk)
      ambient.color.setRGB(
        T.MathUtils.lerp(0.55, 0.46, dusk),
        T.MathUtils.lerp(0.66, 0.52, dusk),
        T.MathUtils.lerp(0.84, 0.74, dusk),
      )
      ambient.intensity = T.MathUtils.lerp(0.06, 0.22, dusk)
      scene.environmentIntensity = T.MathUtils.lerp(0.36, 0.26, dusk)
    }

    // Blend smoothly into dark moonlit starry night when sun is below horizon.
    if (nightFactor > 0.001) {
      sunR = T.MathUtils.lerp(sunR, 0.56, nightFactor)
      sunG = T.MathUtils.lerp(sunG, 0.7, nightFactor)
      sunB = T.MathUtils.lerp(sunB, 0.96, nightFactor)
      sunInt = T.MathUtils.lerp(sunInt, 0.62, nightFactor)
      sun.shadow.intensity = T.MathUtils.lerp(sun.shadow.intensity, 0.52, nightFactor)
      uniforms.fogTint.value.lerp(nightFogColor, nightFactor)
      uniforms.fogSunTint.value.lerp(nightFogMoonColor, nightFactor)
      uniforms.fogDensity.value = T.MathUtils.lerp(uniforms.fogDensity.value, 1.12, nightFactor)
      hemi.color.lerp(nightHemiSky, nightFactor)
      hemi.groundColor.lerp(nightHemiGround, nightFactor)
      hemi.intensity = T.MathUtils.lerp(hemi.intensity, 0.46, nightFactor)
      ambient.color.lerp(nightAmbientColor, nightFactor)
      ambient.intensity = T.MathUtils.lerp(ambient.intensity, 0.14, nightFactor)
      scene.environmentIntensity = T.MathUtils.lerp(scene.environmentIntensity, 0.12, nightFactor)
    }

    uniforms.duskFill.value = dusk
    uniforms.night.value = nightFactor
    sun.color.setRGB(sunR, T.MathUtils.clamp(sunG, 0.28, 1), T.MathUtils.clamp(sunB, 0.12, 1))
    sun.intensity = sunInt

    state.hour = currentHour
    state.weather = currentWeather
    state.elevationDeg = rawElDeg
    state.azimuthDeg = azDeg
    renderer.shadowMap.needsUpdate = true
    return state
  }

  function illuminate(e: number) {
    const angle = (e * Math.PI) / 180
    uniforms.sunDir.value.set(-1, Math.tan(angle), -0.015).normalize()
    uniforms.night.value = 0
    sun.color.setRGB(1, 0.385 + e * 0.014, 0.13 + 0.011 * e)
    sun.intensity = 2.48 + e * 0.215
    renderer.shadowMap.needsUpdate = true
  }

  applyAtmosphere(currentHour, currentWeather, currentDay)
  const skybox = new T.Mesh(
    new T.SphereGeometry(12500, 48, 24),
    new T.ShaderMaterial({
      uniforms,
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
      fragmentShader:
        air +
        sky +
        `varying vec3 ray;
      void main(){gl_FragColor=vec4(heavens(normalize(ray)),1.);}`,
    }),
  )
  skybox.frustumCulled = false
  skybox.renderOrder = 10
  const dome = new T.Scene()
  dome.add(skybox)
  const pmrem = new T.PMREMGenerator(renderer)
  const ibl = pmrem.fromScene(dome, 0.03, 0.5, 16000, { size: 128 })
  scene.environment = ibl.texture
  pmrem.dispose()
  applyAtmosphere(currentHour, currentWeather, currentDay)
  // Render the hills in the same depth buffer as the DEM and the Atlantic.
  const horizon = kogelberg(boundary)
  Object.assign(uniforms, horizon.uniforms)
  function stitch(terrain: T.PlaneGeometry) {
    const material = standard('ground', { roughness: 0.94, flatShading: false })
    Object.assign(material, { defines: { STANDARD: '', DISTANT_HEADLAND: 1 } })
    const rim = new T.Mesh(horizon.geometry(terrain), material)
    rim.name = 'Kogelberg scenery'
    rim.castShadow = rim.receiveShadow = true
    scene.add(rim)
  }
  scene.add(skybox)
  // A camera-relative grid puts sub-metre spacing in the surf and
  // stretches the outer rows to the horizon. Waves stay in world coordinates.
  const resolution = matchMedia('(pointer: coarse)').matches ? 400 : 576
  const plane = new T.PlaneGeometry(2, 2, resolution, resolution).rotateX(-Math.PI / 2)
  const a = plane.attributes.position
  const warp = (v: number) => 110 * v + 300 * v ** 3 + 1300 * v ** 9 + 16200 * v ** 23
  // World spacing of the stretched grid, used to filter sub-grid swells.
  const spacing = new T.BufferAttribute(new Float32Array(a.count * 2), 2)
  const step = (v: number) => warp(v + 1 / resolution) - warp(v - 1 / resolution)
  for (let i = 0; i < a.count; i++) {
    spacing.setXY(i, step(a.getX(i)), step(a.getZ(i)))
    a.setXYZ(i, warp(a.getX(i)), 0, warp(a.getZ(i)))
  }
  plane.setAttribute('spacing', spacing)
  const ocean = new T.Mesh(
    plane,
    new T.ShaderMaterial({
      uniforms: { ...uniforms, windField: { value: windField() } },
      transparent: true,
      depthWrite: false,
      vertexShader: 'uniform sampler2D weather;\nuniform float clockTime;\n' + swash + shelf + vertexShader,
      fragmentShader: air + sky + wake + shelf + water,
    }),
  )
  ocean.name = 'Atlantic swells'
  ocean.frustumCulled = false
  ocean.renderOrder = 3
  scene.add(ocean)
  const last = new T.Vector3(Infinity, Infinity, Infinity)
  function tick(p: T.Vector3, time: number) {
    uniforms.clockTime.value = time
    if (p.distanceTo(last) > Math.max(16, p.y * 0.18) || renderer.shadowMap.needsUpdate) {
      last.copy(p)
      const radius = Math.min(2200, Math.max(175, p.y * 5.2))
      sun.shadow.normalBias = 0.065 + radius * 0.00051
      sun.target.position.set(p.x, Math.max(20, p.y * 0.55), p.z)
      sun.position.copy(sun.target.position).addScaledVector(uniforms.sunDir.value, 3650)
      Object.assign(sun.shadow.camera, {
        near: 5,
        far: 7400,
        left: -radius,
        right: radius,
        top: radius,
        bottom: -radius,
      })
      sun.shadow.camera.updateProjectionMatrix()
      renderer.shadowMap.needsUpdate = true
    }
  }
  return {
    illuminate,
    setAtmosphere: applyAtmosphere,
    getAtmosphere: () => state,
    tick,
    stitch,
  }
}
