import { latLonToWorld } from '../terrain/geoProjection'
// Camera centres and compass readings visible in the supplied captures.
export const villageViews = [
  ['central', 3, -34.3502749, 18.8305844, 168.36, 83.55],
  ['pringle', 4, -34.3503903, 18.8305908, 168.36, 83.55],
  ['peak', 8, -34.3509242, 18.8307139, 253.62, 78.12],
  ['south', 12, -34.3512462, 18.8307315, 174.61, 91.13],
  ['crescent', 15, -34.3519443, 18.8308998, 261.7, 91.5],
  ['pass', 17, -34.3508021, 18.8297008, 52.84, 95.39],
  ['pass-shops', 18, -34.3506762, 18.8298518, 45.99, 96.14],
] as const

export function streetView(index: number) {
  const [, , lat, lon, bearing, tilt] = villageViews[index]
  const point = latLonToWorld(lat, lon),
    az = (bearing * Math.PI) / 180
  return [
    point.x,
    point.z,
    1.82,
    point.x + 30 * Math.sin(az),
    point.z - 30 * Math.cos(az),
    30 * Math.tan(((tilt - 90) * Math.PI) / 180),
  ]
}
