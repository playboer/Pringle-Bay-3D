import { asset } from '../assets'

type Metadata = {
  widthMeters: number
  depthMeters: number
  minLat: number
  maxLat: number
  minLon: number
  maxLon: number
  columns: number
  rows: number
  minElevationMeters: number
  maxElevationMeters: number
}
export type Coord = [number, number]
export type Tags = Record<string, string>
export type Feature = {
  id: string
  properties: Tags
  geometry:
    | { type: 'LineString'; coordinates: Coord[] }
    | { type: 'Polygon'; coordinates: Coord[][] }
    | { type: 'MultiPolygon'; coordinates: Coord[][][] }
}

let meta: Metadata
export async function loadProjection() {
  meta = await (await fetch(asset('terrain/terrain_meta.json'))).json()
  if (
    !(meta.maxLat > meta.minLat && meta.maxLon > meta.minLon && meta.widthMeters > 0 && meta.depthMeters > 0)
  )
    throw Error('Invalid terrain bounds')
  return meta
}
export function latLonToWorld(lat: number, lon: number) {
  return {
    x: ((lon - meta.minLon) / (meta.maxLon - meta.minLon) - 0.5) * meta.widthMeters,
    z: (0.5 - (lat - meta.minLat) / (meta.maxLat - meta.minLat)) * meta.depthMeters,
  }
}
export function project([lon, lat]: Coord) {
  return latLonToWorld(lat, lon)
}
export const legacyOrigin = () => latLonToWorld(-34.349, 18.833)
