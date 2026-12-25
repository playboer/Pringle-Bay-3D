import * as T from 'three'
import type { Palette } from '../materials/world'
import { height } from '../terrain/land'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { random } from '../terrain/geography'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// The photos show a mix of light hatchbacks and estate cars parked nose-in.
// Sections are lateral half width, sill and shoulder heights at each station.
function body(rows: number[][]) {
  const p: number[] = [],
    idx: number[] = []
  rows.forEach(([z, w, b, t], i) => {
    const start = p.length / 3
    for (const [u, h] of [
      [-0.85, b],
      [0.85, b],
      [0.985, b + 0.08],
      [1, t - 0.118],
      [0.946, t - 0.038],
      [0.79, t],
      [0, t + 0.02],
      [-0.79, t],
      [-0.946, t - 0.038],
      [-1, t - 0.118],
      [-0.985, b + 0.08],
    ])
      p.push(w * u, h, z)
    if (!i) return
    for (let j = 0; j < 11; j++) {
      const a = start + j,
        b = start + ((j + 1) % 11)
      idx.push(a - 11, b - 11, a, b - 11, b, a)
    }
  })
  const k = p.length / 3 - 11
  for (let j = 1; j < 10; j++) idx.push(0, j + 1, j, k, k + j, k + j + 1)
  const g = new T.BufferGeometry()
  g.setIndex(idx)
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.computeVertexNormals()
  return g
}
export function vehicles(scene: T.Scene, standard: Palette['standard']) {
  const rng = random(832)
  const hull = body([
    [-2.14, 0.68, 0.397, 0.94],
    [-2.06, 0.838, 0.33, 1.025],
    [-1.88, 0.902, 0.299, 1.031],
    [-1.4, 0.921, 0.283, 1.047],
    [-0.18, 0.922, 0.282, 0.976],
    [1.28, 0.92, 0.26, 0.934],
    [1.79, 0.88, 0.295, 0.871],
    [2.04, 0.775, 0.326, 0.771],
    [2.123, 0.649, 0.385, 0.682],
  ])
  const window = body([
    [-1.937, 0.774, 0.95, 1.096],
    [-1.53, 0.707, 0.94, 1.518],
    [-0.9, 0.717, 0.926, 1.551],
    [0.167, 0.724, 0.899, 1.523],
    [0.418, 0.746, 0.89, 1.435],
    [1.018, 0.838, 0.862, 1.001],
  ])
  const box = new RoundedBoxGeometry(1, 1, 1, 2, 0.126)
  const rubber = new T.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2)
  const paint = standard('lacquer', { metalness: 0.29, roughness: 0.34 }),
    pane = standard('carGlass', { roughness: 0.132, metalness: 0.36 }),
    trim = standard('trim', { roughness: 0.69 })
  const groups = new Map<
    string,
    { geometry: T.BufferGeometry; material: T.Material; list: [T.Matrix4, T.Color][] }
  >()
  const shadow = document.createElement('canvas')
  shadow.width = shadow.height = 64
  const ctx = shadow.getContext('2d')!,
    fade = ctx.createRadialGradient(32, 32, 12, 32, 32, 32)
  fade.addColorStop(0, '#000e')
  fade.addColorStop(1, '#0000')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 64, 64)
  const shade = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(shadow),
    transparent: true,
    depthWrite: false,
  })
  const mat = new T.Matrix4(),
    tmp = new T.Object3D()
  function add(g: T.BufferGeometry, m: T.Material, color: number) {
    const key = g.id + '/' + m.uuid
    if (!groups.has(key)) groups.set(key, { geometry: g, material: m, list: [] })
    groups.get(key)!.list.push([mat.clone(), new T.Color(color)])
  }
  function park(x: number, z: number, yaw: number, tint: number, surface: number) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      scale = 0.87 + 0.138 * rng(),
      H = 0.875 + 0.191 * rng()
    const floor = (a: number, b: number) =>
      height(x + scale * (a * c + b * s), z + scale * (b * c - a * s)) + surface
    const average = [-1, 1].reduce((v, k) => v + floor(0.86, k * 1.36) + floor(-0.86, k * 1.36), 0) / 4
    const frame = new T.Matrix4()
      .makeRotationY(yaw)
      .scale(new T.Vector3(scale, H, scale))
      .setPosition(x, average, z)
    frame.elements[1] = (floor(0.86, 0) - floor(-0.86, 0)) / 1.72
    frame.elements[9] = (floor(0, 1.36) - floor(0, -1.36)) / 2.72
    function part(
      g: T.BufferGeometry,
      m: T.Material,
      col: number,
      a = 0,
      y = 0,
      b = 0,
      w = 1,
      h = 1,
      d = 1,
      tilt = 0,
    ) {
      tmp.position.set(a, y, b)
      tmp.rotation.set(tilt, 0, 0)
      tmp.scale.set(w, h, d)
      tmp.updateMatrix()
      mat.multiplyMatrices(frame, tmp.matrix)
      if (g === rubber) mat.elements[13] = floor(a, b) + 0.31 * H
      add(g, m, col)
    }
    part(hull, paint, tint)
    part(window, pane, 0x27313a)
    part(box, paint, tint, 0, 1.541, -0.66, 1.36, 0.084, 1.82)
    for (const i of [-1, 1]) {
      part(box, trim, 0x1b2022, 0.789 * i, 1.208, -0.592, 0.076, 0.57, 0.101)
      part(box, paint, tint, 0.775 * i, 1.241, -1.674, 0.113, 0.691, 0.168, 0.704)
      part(box, paint, tint, 0.774 * i, 1.21, 0.65, 0.081, 0.86, 0.083, -0.903)
      part(box, paint, tint, 0.947 * i, 1.033, 0.812, 0.207, 0.136, 0.133)
      part(box, trim, 0x212325, 0.919 * i, 0.373, 0, 0.04, 0.075, 2.46)
      for (const j of [-1, 1]) {
        part(rubber, trim, 0x121318, 0.86 * i, 0.325, 1.356 * j, 0.222, 0.665, 0.665)
        part(rubber, paint, 0xafb2b6, 0.975 * i, 0.325, 1.356 * j, 0.023, 0.44, 0.44)
        part(rubber, trim, 0x44464b, 0.991 * i, 0.325, 1.356 * j, 0.016, 0.328, 0.328)
        part(rubber, paint, 0xc3c0b7, 1.001 * i, 0.325, 1.356 * j, 0.024, 0.133, 0.133)
        part(box, paint, 0x807f7a, 0.91 * i, 0.855, -0.38 + j * 0.572, 0.031, 0.034, 0.201)
      }
      part(box, paint, 0xc52e21, 0.613 * i, 0.824, -2.095, 0.386, 0.16, 0.133)
      part(box, paint, 0xdbe2dc, 0.61 * i, 0.716, 2.034, 0.391, 0.148, 0.137)
      part(box, trim, 0x18191c, 0, 0.418, 2.1 * i, 1.25, 0.095, 0.091)
      part(box, trim, 0xf0ead9, 0, 0.555, 2.14 * i, 0.46, 0.119, 0.034)
    }
    part(box, trim, 0x292a2d, 0, 0.652, 2.114, 0.89, 0.156, 0.033)
    for (const k of [-1, 1]) {
      part(box, trim, 0x393c41, 0, 0.655, k * 2.14, 0.592, 0.104, 0.037)
      part(box, paint, 0xbabbb6, 0, 0.727, 2.133 * k, 0.102, 0.061, 0.023)
      part(box, trim, 0x28292a, k * 0.922, 0.612, -0.45, 0.014, 0.51, 0.016)
      part(box, paint, 0x959398, k * 0.87, 0.986, -0.31, 0.017, 0.037, 1.78)
    }
    const shadowPlane = new T.PlaneGeometry(3.32, 5.7, 5, 9).rotateX(-Math.PI / 2)
    const v = shadowPlane.attributes.position
    for (let i = 0; i < v.count; i++) {
      const a = v.getX(i),
        b = v.getZ(i)
      v.setXYZ(i, x + scale * (a * c + b * s), floor(a, b) + 0.035, z + scale * (b * c - a * s))
    }
    shadows.push(shadowPlane)
  }
  const shadows: T.BufferGeometry[] = []
  function finish() {
    for (const { geometry, material, list } of groups.values()) {
      const inst = new T.InstancedMesh(geometry, material, list.length)
      list.forEach(([m, c], i) => {
        inst.setMatrixAt(i, m)
        inst.setColorAt(i, c)
      })
      inst.castShadow = inst.receiveShadow = true
      inst.name = 'Village parking'
      scene.add(inst)
    }
    const stamp = new T.Mesh(mergeGeometries(shadows), shade)
    stamp.renderOrder = 8
    scene.add(stamp)
  }
  return { park, finish }
}
