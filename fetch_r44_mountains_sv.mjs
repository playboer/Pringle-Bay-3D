import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { clarenceDrive } from '../src/terrain/clarence.ts'

const read = async (path) => JSON.parse(await readFile('public/terrain/' + path, 'utf8'))
const m = await read('terrain_meta.json')
const route = clarenceDrive((await read('pringle_bay_osm.geojson')).features)
const segments = []
let length = 0
for (let i = 1; i < route.length; i++) {
  const [lon, lat] = route[i - 1],
    dx = route[i][0] - lon,
    dy = route[i][1] - lat
  // North-to-southeast route, clipped to the existing DEM.
  const a = Math.max(0, (m.maxLat - lat) / dy),
    b = Math.min(1, (m.maxLon - lon) / dx)
  if (b <= a || lat < m.minLat || lon > m.maxLon) continue
  const east = (dx * m.widthMeters) / (m.maxLon - m.minLon),
    north = (dy * m.depthMeters) / (m.maxLat - m.minLat)
  const size = (b - a) * Math.hypot(east, north)
  segments.push({
    s: length,
    size,
    lon,
    lat,
    dx,
    dy,
    a,
    b,
    bearing: (Math.atan2(east, north) * 180) / Math.PI,
  })
  length += size
}
const cache = '.cache/streetview_r44_mountains'
let key = process.env.GOOGLE_MAPS_API_KEY
for (const file of ['.env', 'streetviews.env']) {
  if (!key && existsSync(file))
    key = (await readFile(file, 'utf8')).match(/^GOOGLE_MAPS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1]
}
if (!key) throw Error('No key configured. Check references/r44_mountains/')
await mkdir(cache, { recursive: true })
async function request(suffix, params) {
  for (let n = 0; n < 3; n++) {
    const r = await fetch(
      'https://maps.googleapis.com/maps/api/streetview' +
        suffix +
        '?' +
        new URLSearchParams({ ...params, key }),
      { signal: AbortSignal.timeout(18000) },
    ).catch(() => null)
    if (r && r.status < 500 && r.status !== 429) return r
    await new Promise((resolve) => setTimeout(resolve, 1000 * (n + 1)))
  }
  throw Error('Street View network failure')
}
const count = Math.round(length / 175),
  manifest = []
for (let i = 0; i <= count; i++) {
  const s = (length * i) / count
  const g = segments.find((l) => l.s + l.size >= s) ?? segments.at(-1)
  const t = g.a + ((g.b - g.a) * (s - g.s)) / g.size
  const location = [g.lat + t * g.dy, g.lon + t * g.dx].join(',')
  const prefix = String(i).padStart(2, '0'),
    path = cache + '/' + prefix + '.json'
  const meta = existsSync(path)
    ? JSON.parse(await readFile(path, 'utf8'))
    : await (await request('/metadata', { location, radius: 30, source: 'outdoor' })).json()
  if (!['OK', 'ZERO_RESULTS', 'NOT_FOUND'].includes(meta.status))
    throw Error('Metadata status ' + meta.status)
  const record = { s, location, meta, frames: [] }
  if (meta.status === 'OK') {
    await writeFile(path, JSON.stringify(meta))
    const views = [['inland', -90]]
    if (i <= 1) views.push(['north', 180])
    if (i >= count - 1) views.push(['east', 0])
    for (const [view, offset] of views) {
      const heading = +((g.bearing + offset + 360) % 360).toFixed(2),
        file = prefix + '-' + view + '.jpg'
      if (!existsSync(cache + '/' + file)) {
        const r = await request('', {
          pano: meta.pano_id,
          heading,
          size: '640x640',
          fov: 90,
          pitch: 10,
          return_error_code: true,
        })
        if (!r.ok || !r.headers.get('content-type')?.startsWith('image/jpeg'))
          throw Error(file + ' status ' + r.status)
        const bytes = Buffer.from(await r.arrayBuffer())
        if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
          throw Error('Incomplete image')
        await writeFile(cache + '/' + file, bytes)
      }
      record.frames.push({ file, heading })
    }
  }
  manifest.push(record)
  console.log(prefix, Math.round(s), meta.status, meta.date)
  await writeFile(cache + '/manifest.json', JSON.stringify(manifest, null, 2))
}
