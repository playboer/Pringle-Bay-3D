import type { Coord, Feature } from './geoProjection'

// Follow the connected OSM ways from Rooi-Els to Betty's Bay, including
// the portions beyond the original DEM. Ignore the unrelated Clarence Road.
export function clarenceDrive(features: Feature[]) {
  const links = new Map<string, Coord[]>()
  for (const { properties, geometry } of features) {
    if (geometry.type !== 'LineString' || !/^R\s*44$/i.test(properties.ref)) continue
    const path = geometry.coordinates
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      for (const [from, to] of [
        [a, b],
        [b, a],
      ]) {
        const key = String(from)
        if (!links.has(key)) links.set(key, [])
        links.get(key)!.push(to)
      }
    }
  }
  const ends = [...links].filter(([, n]) => n.length === 1).map(([k]) => k.split(',').map(Number) as Coord)
  if (ends.length !== 2) throw Error('Expected a single R44 corridor')
  const path = [ends.sort((a, b) => b[1] - a[1])[0]]
  while (path.length < links.size) {
    const next = links.get(String(path.at(-1)))!.filter((p) => String(p) !== String(path.at(-2)))
    if (next.length !== 1) throw Error('Disconnected or branched R44')
    path.push(next[0])
  }
  return path
}
