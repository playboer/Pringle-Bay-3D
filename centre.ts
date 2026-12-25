import { Vector3 } from 'three'
import { latLonToWorld } from './geoProjection'
export function centrePoint(x: number, z: number) {
  const p = latLonToWorld(-34.351, 18.831)
  return new Vector3(p.x + x, 0, p.z + z)
}
export function commercial(x: number, z: number) {
  const p = latLonToWorld(-34.351, 18.831)
  return x > p.x - 170 && x < p.x + 116 && z > p.z - 112 && z < p.z + 122
}
