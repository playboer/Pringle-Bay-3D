import * as T from 'three'
import { random, noise, coast, X, Z } from '../terrain/geography'
import { locateBeachEnd, openBeach, oldHeadlandScatter, shorePlanting } from '../terrain/southernShore'
import { buffelsValley } from '../terrain/buffels'
import { bounds, height, offshoreDistance, scatterHeight } from '../terrain/land'
import type { Palette } from '../materials/world'
import { shrubTexture, sprays, rootPlant, understorey } from './plant'
import shrub from '../shaders/shrub.glsl?raw'
import { coastalRocks } from '../terrain/ledges'
import { osmRoads } from './OsmRoads'
import { streetStones } from './streetStones'
import { plantGardens } from './gardens'
import { gradeFoliageColor, thicketDensity } from './botany'
import { osmBuildings } from './OsmBuildings'
import { zandraScrub } from './zandra'
import { hangklipScrub } from './HangklipCorridor'
import { sidePlanting } from './SideStreetsCorridor'
import { annePlanting } from './AnneCorridor'
import { buffelsPlanting } from './BuffelsCorridor'
import { legacyOrigin, type Feature } from '../terrain/geoProjection'
import { shops } from './shops'
import { commercial } from '../terrain/centre'
import { coastalPalette } from '../materials/coastalPalette'

export function settlement(scene: T.Scene, { standard, uniforms }: Palette, features: Feature[]) {
  locateBeachEnd(features)
  const valley = buffelsValley(features)
  const wetlandRange = 1030
  uniforms.riverMap.value = valley.map
  const rng = random(277),
    choose = (items: number[]) => items[Math.floor(rng() * items.length)]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 4096
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, 4096, 4096)
  ctx.translate(2048, 2048)
  const origin = legacyOrigin()
  ctx.scale(4096 / (bounds.east * 2), 4096 / (bounds.south * 2))
  ctx.lineJoin = ctx.lineCap = 'round'
  const { network, updateStones, shoulders } = osmRoads(scene, standard, features, ctx)
  // Keep the original random sequence outside the new plots. Bit 1 is
  // the mapped village mask, bit 2 is the combined mask after infill,
  // bit 4 is a detailed street, bit 8 retains only the previous random
  // draw order for removed placeholders (temporary green channel).
  const exclusion = new Uint8Array(4096 * 4096)
  function snapshot(bit: number) {
    const image = ctx.getImageData(0, 0, 4096, 4096)
    const pixels = image.data
    for (let i = 0; i < exclusion.length; i++) {
      if (pixels[4 * i]) exclusion[i] |= bit
      else if (pixels[4 * i + 1]) exclusion[i] |= bit === 1 ? 1 : 8
      pixels[4 * i + 1] = 0
    }
    if (bit === 2) ctx.putImageData(image, 0, 0)
  }
  const mask = (x: number, z: number) =>
    exclusion[
      Math.floor(2048 + (x * 2048) / bounds.east) + 4096 * Math.floor(2048 + (z * 2048) / bounds.south)
    ]
  const excluded = (x: number, z: number) => !!(mask(x, z) & 6)
  const mapped = (x: number, z: number) => !!(mask(x, z) & 1)
  function shade(x: number, z: number, w: number, d: number, theta: number, opacity: number) {
    if (!(mask(x, z) & 1) && mask(x, z) & 14) return
    ctx.save()
    ctx.translate(x, z)
    ctx.rotate(-theta)
    ctx.scale(w, d)
    const grad = ctx.createRadialGradient(0, 0, 0.19, 0, 0, 1)
    grad.addColorStop(0, 'rgba(0,0,255,' + opacity + ')')
    grad.addColorStop(1, 'rgba(0,0,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  const batches = new Map<
    string,
    { g: T.BufferGeometry; m: T.Material; range: number; items: [T.Matrix4, number][] }
  >()
  const temp = new T.Object3D()
  const card = sprays()
  const leaf = standard('leaf', { map: shrubTexture(), alphaTest: 0.36, side: T.DoubleSide, roughness: 0.91 })
  const potted = leaf.clone()
  potted.onBeforeCompile = leaf.onBeforeCompile
  potted.customProgramCacheKey = leaf.customProgramCacheKey
  const leafRng = random(8132)
  const tints = [0x88865d, 0x9a9c85, 0x777e55, 0xa09473, 0x696345, 0x8e7568, 0x78816c]
  function place(
    g: T.BufferGeometry,
    m: T.Material,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    roll = 0,
    range = Infinity,
    inClearing = false,
    wetland = false,
  ) {
    if (x < bounds.west || x > bounds.east || z < bounds.north || z > bounds.south) return
    const foliage = m === leaf
    // Shop planters have a raised soil surface, distinct from open-ground plants.
    const inPot = foliage && y > height(x, z) + 0.3
    if (foliage) {
      if (inPot) m = potted
      g = card
      const tint = color
      const k = leafRng()
      yaw += k * Math.PI * 2
      color = tints[Math.floor(leafRng() * tints.length)]
      if (h < 0.6) color = [0xaba080, 0x999675, 0xb19d73, 0x827c60][Math.floor(leafRng() * 4)]
      if (!inClearing && (mask(x, z) === 2 || mask(x, z) & 8)) return
      w *= 0.84 + 0.23 * leafRng()
      h *= 0.89 + 0.22 * leafRng()
      if (!inClearing && mask(x, z) === 4) return
      if (!inPot) {
        color = wetland ? tint : valley.shadePlant(x, z, color)
        if (!color) return
      }
    }
    const key = [g.id, m.uuid, range, Math.floor(x / 495), Math.floor(z / 495)].join('/')
    let batch = batches.get(key)
    if (!batch) batches.set(key, (batch = { g, m, range, items: [] }))
    if (foliage) {
      const matrix = new T.Matrix4()
      rootPlant(matrix, x, z, w, h, yaw, inPot ? y : undefined)
      batch.items.push([matrix, color])
      return
    }
    temp.position.set(x, y, z)
    temp.rotation.set(0, yaw, roll, 'YXZ')
    temp.scale.set(w, h, d)
    temp.updateMatrix()
    batch.items.push([temp.matrix.clone(), color])
  }
  const { lots, floors, added, gardens, colliders } = osmBuildings(
    scene,
    standard,
    features,
    ctx,
    place,
    shoulders,
    () => snapshot(1),
    () => snapshot(2),
  )
  if (!added) snapshot(3)
  else {
    // Read back only the detailed blocks after building the road scene.
    const m = ctx.getTransform()
    for (const [x, z, w, d] of [
      [-363, -416, 505, 560],
      [850, -190, 165, 125],
      [740, -870, 590, 540],
      [413, -782, 810, 250],
      [16, -967, 458, 435],
    ]) {
      const x0 = Math.floor(x * m.a + m.e),
        z0 = Math.floor(z * m.d + m.f)
      const width = Math.ceil(w * m.a),
        depth = Math.ceil(d * m.d)
      const pixels = ctx.getImageData(x0, z0, width, depth).data
      for (let j = 0; j < depth; j++)
        for (let i = 0; i < width; i++) {
          const k = (z0 + j) * 4096 + x0 + i
          if (!(exclusion[k] & 3) && pixels[4 * (j * width + i)]) exclusion[k] |= 4
        }
    }
  }
  // Reuse the buffered mask to soften the outside of each verge.

  ctx.globalCompositeOperation = 'lighter'
  function rockShape(res: number) {
    const geo = new T.IcosahedronGeometry(1, res)
    const attr = geo.attributes.position
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i),
        y = attr.getY(i),
        z = attr.getZ(i)
      const f = 1 + 0.24 * noise(4 * x + z, 4 * y)
      attr.setXYZ(i, x * f + y * 0.37, Math.min(0.67 + 0.16 * noise(x * 7, z * 7), y * f) + 0.13 * x, z * f)
    }
    geo.computeVertexNormals()
    return geo
  }
  const geo = rockShape(1)
  const ledges = coastalRocks(scene, { standard, uniforms }, excluded)
  const granite = standard('rock', { roughness: 0.83 })
  function boulder(x: number, z: number, r: number) {
    const y = height(x, z)
    if (z > bounds.south || z < bounds.north || offshoreDistance(x, z) > 20 || mapped(x, z)) return
    const yaw = 0.32 + rng() * 0.87
    // Preserve the existing seeded stream used by the village scatterer.
    const h = r * (0.45 + rng() * 0.66),
      roll = 0.32 * rng()
    if (excluded(x, z)) return
    const range = r < 1 ? 380 : r < 2 ? 900 : 3200
    if (y >= 9 && y < 19 && oldHeadlandScatter(x, z)) {
      // Reuse the upland batch with ankle-high scree on the coastal
      // fringe so distant mountain batches retain their original order.
      place(geo, granite, 0x676762, x, y - 0.04, z, r * 0.092, h * 0.054, r * 0.065, yaw, roll, range)
      return
    }
    if (y < 9) ledges.ledge(x, z, r, h, r * 0.71, yaw, range)
    else
      place(geo, granite, y < 1 ? 0x797875 : 0x998e85, x, y - 0.32 * r, z, r, h, r * 0.71, yaw, roll, range)
    if (y < 9 && (openBeach(x, z) || oldHeadlandScatter(x, z))) return
    shade(x, z, r * 1.9, r * 1.37, yaw, 0.82)
  }
  for (let j = 0; j < 1350; j++) {
    const p = coast.getPointAt(rng()).add(new T.Vector3(origin.x, 0, origin.z)),
      beach = p.x > origin.x + X(322) && p.z > origin.z + Z(419) && p.z < origin.z + Z(596)
    if (beach && rng() < 0.96) continue
    const x = p.x + rng() * 130 - 65,
      z = p.z + rng() * 130 - 65
    for (let i = 0; i < 13; i++)
      boulder(x + rng() * 26 - 13, z + rng() * 26 - 13, 0.35 + rng() ** 2 * (beach ? 1.8 : 5.6))
  }
  for (let j = 0; j < 58; j++)
    boulder(origin.x + X(405.7 + rng() * 3.95), origin.z + Z(506.3 + rng() * 2.3), 0.11 + rng() ** 2 * 1.35)
  for (let j = 0; j < 5200; j++) {
    const x = rng() * 4200 - 2100,
      z = rng() * 4600 - 2300
    if (height(x, z) > 88) boulder(x, z, 2 + rng() * 9)
  }
  const plantDepth = new T.MeshDepthMaterial({
    map: leaf.map,
    alphaTest: leaf.alphaTest,
    side: T.DoubleSide,
    depthPacking: T.RGBADepthPacking,
  })
  plantDepth.onBeforeCompile = (shader) => {
    shader.uniforms.clockTime = uniforms.clockTime
    shader.vertexShader =
      'uniform float clockTime;\n' +
      shader.vertexShader
        .replace('#include <uv_vertex>', shrub)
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
  }
  shops(scene, standard, place, shade, ctx, leaf, floors, excluded)

  const gradedCol = new T.Color()
  for (let j = 0; j < 123000; j++) {
    const x = -2180 + rng() * 3830,
      z = -1950 + rng() * 3160,
      y = height(x, z)
    if (scatterHeight(x, z) < 4.2 || y > 170 || commercial(x, z) || mapped(x, z)) continue
    // Multi-octave 2D organic thicket density mask (wind-swept bands & natural clearings)
    const dens = thicketDensity(x, z)
    const size = (0.55 + rng() ** 1.45 * 2.05) * (0.78 + 0.52 * dens)
    if (rng() > coastalPalette.density.background * (0.18 + dens * 0.92)) continue
    const col = gradeFoliageColor(x, z, y, size < 0.9 ? 1 : 2, rng, gradedCol).getHex()
    const yaw = rng() * Math.PI * 2
    place(card, leaf, col, x, y, z, size * (1.75 + rng() * 0.42), size, 1, yaw, 0, 860)
    shade(x, z, size * 1.55, size * 1.43, yaw, 0.73)
  }
  function garden(lot: { x: number; z: number }) {
    for (let i = 0; i < 42; i++) {
      if (rng() > coastalPalette.density.lot) continue
      const x = lot.x + rng() * 44 - 22,
        z = lot.z + rng() * 44 - 22
      if (commercial(x, z) || mapped(x, z) || scatterHeight(x, z) < 1) continue
      const y = height(x, z),
        size = 0.43 + rng() ** 2 * 1.8,
        yaw = rng() * Math.PI * 2
      const col = gradeFoliageColor(x, z, y, size < 0.9 ? 1 : 2, rng, gradedCol).getHex()
      place(card, leaf, col, x, y, z, size * (1.82 + rng() * 0.36), size, 1, yaw, 0, 430)
      shade(x, z, size * 1.55, size * 1.43, yaw, 0.75)
    }
  }
  const firstNew = lots.length - added
  lots.slice(0, firstNew).forEach(garden)
  for (let i = 0; i < 42200; i++) {
    const x = rng() * 3980 - 2030,
      z = rng() * 2750 - 1830
    const y = height(x, z)
    if (commercial(x, z) || mapped(x, z) || scatterHeight(x, z) < 4.6 || y > 109) continue
    const dens = thicketDensity(x, z)
    if (rng() > 0.2 + dens * 0.9) continue
    const scale = (1.1 + rng() * 1.9) * (0.82 + 0.36 * dens)
    const yaw = rng() * Math.PI * 2
    const col = gradeFoliageColor(x, z, y, 2, rng, gradedCol).getHex()
    place(card, leaf, col, x, y, z, scale * (1.72 + rng() * 0.4), scale, 1, yaw, 0, 1560)
    shade(x, z, scale * 1.57, scale * 1.25, yaw, 0.67)
  }
  // Low roadside growth. Samples use the local street normal to leave wheel tracks clear.
  for (const road of network) {
    const length = road.getLength()
    for (let n = 0; n < length; n += 1.25) {
      const p = road.getPointAt(n / length),
        v = road.getTangentAt(n / length)
      for (const sign of [-1, 1]) {
        if (rng() > coastalPalette.density.roadside) continue
        const dist = (3.68 + 4.3 * rng()) * sign,
          x = p.x + v.z * dist,
          z = p.z - v.x * dist
        if (commercial(x, z) || mapped(x, z) || scatterHeight(x, z) < 1) continue
        const h = 0.22 + rng() ** 2 * 0.89
        place(
          card,
          leaf,
          choose([0x949650, 0xb9a969, 0x637657, 0xb38974]),
          x,
          height(x, z),
          z,
          h * (1.2 + 1.4 * rng()),
          h,
          1,
          0,
          0,
          165,
        )
        shade(x, z, h * 2.08, h * 1.72, 0, 0.82)
      }
    }
  }
  // Fill in the verges with silvery grass clumps in loose patches.
  for (const road of network) {
    const length = road.getLength()
    for (let n = 0; n < length; n += 2.5) {
      const p = road.getPointAt(n / length),
        v = road.getTangentAt(n / length)
      const side = rng() < 0.5 ? 1 : -1
      for (let k = 0; k < 6; k++) {
        if (rng() > coastalPalette.density.verge) continue
        const offset = side * (3.25 + rng() ** 2 * 2.7)
        const x = p.x + v.z * offset + rng() - 0.5,
          z = p.z - v.x * offset + rng() - 0.5
        if (commercial(x, z) || mapped(x, z) || scatterHeight(x, z) < 1) continue
        const h = 0.15 + rng() * 0.35
        place(
          card,
          leaf,
          choose([0xb8b184, 0xbdad78, 0xbfa881, 0xa5ad84]),
          x,
          height(x, z),
          z,
          h * 1.9,
          h,
          1,
          0,
          0,
          118,
        )
      }
    }
  }
  lots.slice(firstNew).forEach(garden)
  zandraScrub(({ x, y: z }, size) => {
    if (excluded(x, z)) return
    place(card, leaf, 0x848460, x, height(x, z), z, size * 2.05, size, 1, 0, 0, 700)
    shade(x, z, size * 1.47, size * 1.32, 0, 0.68)
  })
  hangklipScrub(({ x, y: z }, size, lawn) => {
    if (mapped(x, z) || (excluded(x, z) && !lawn)) return
    place(card, leaf, 0x848460, x, height(x, z), z, size * 1.86, size, 1, 0, 0, 560, lawn)
    shade(x, z, size * 1.54, size * 1.36, 0, 0.68)
  })
  buffelsPlanting(place, card, leaf, potted, standard('timber'), excluded)
  annePlanting(({ x, y: z }, size, lawn) => {
    if (mapped(x, z) || (!lawn && excluded(x, z))) return
    place(card, leaf, 0x78816c, x, height(x, z), z, size * 1.61, size, 1, 0, 0, 470, true)
    shade(x, z, size * 1.66, size * 1.33, 0, 0.79)
  })
  ledges.finish()
  valley.plant((x, z, w, h, tint) => {
    if (excluded(x, z) || mapped(x, z) || valley.bank(x, z) < 0.5) return
    place(card, leaf, tint, x, height(x, z), z, w, h, 1, 0, 0, wetlandRange, true, true)
  })
  shorePlanting((x, z, h) => {
    if (excluded(x, z) || mapped(x, z)) return
    place(card, leaf, 0x56603d, x, height(x, z), z, h * 1.95, h, 1, 0, 0, 920, true, true)
    shade(x, z, h * 1.56, h * 1.32, 0, 0.55)
  })
  sidePlanting(({ x, y: z }, size) => {
    if (excluded(x, z) || mapped(x, z) || height(x, z) < 2.1) return
    place(card, leaf, 0x626644, x, height(x, z), z, size * 1.87, size, 1, 0, 0, 450, true)
    shade(x, z, size * 1.25, size, 0, 0.67)
  })
  const tex = new T.CanvasTexture(canvas)
  tex.flipY = false
  tex.anisotropy = 4
  uniforms.streets.value = tex
  const meshes: [T.InstancedMesh, number][] = []
  for (const { g, m, range, items } of batches.values()) {
    const mesh = new T.InstancedMesh(g, m, items.length)
    items.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, tempColor.setHex(color))
    })
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    if (m === leaf || m === potted) {
      mesh.customDepthMaterial = plantDepth
      mesh.name = m === leaf ? 'Fynbos' : 'Planter foliage'
      if (range === wetlandRange) mesh.userData.valley = true
    }
    scene.add(mesh)
    meshes.push([mesh, range])
  }
  streetStones(scene, standard, shoulders, shade)
  const grass = understorey(scene, card, leaf, plantDepth, (x, z) => {
    if (
      x < bounds.west ||
      x > bounds.east ||
      z < bounds.north ||
      z > bounds.south ||
      excluded(x, z) ||
      valley.bank(x, z) < 1 ||
      commercial(x, z)
    )
      return false
    const y = height(x, z)
    return y > 4.1 && y < 370 && noise(x * 0.083, z * 0.083) > -0.66
  })
  let updateGardens: ReturnType<typeof plantGardens> | undefined
  const update = (p: T.Vector3) => {
    // Wait for the final displaced triangle surface, including refined slopes.
    updateGardens ??= plantGardens(scene, standard, gardens, shoulders, excluded, valley.bank, shade, uniforms.clockTime)
    updateGardens(p)
    ledges.update(p)
    grass(p)
    updateStones(p)
    for (const [mesh, range] of meshes) mesh.visible = mesh.boundingSphere!.distanceToPoint(p) < range
  }
  return Object.assign(update, { roads: shoulders, colliders, riverBank: valley.bank })
}
const tempColor = new T.Color()
