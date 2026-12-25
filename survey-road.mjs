import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'

export async function surveyRoad({
  slug,
  road,
  from,
  to = () => false,
  northern = false,
  loop = false,
  retryDefault = false,
}) {
  const cache = '.cache/streetview_' + slug
  const read = async (path) => JSON.parse(await readFile(path, 'utf8'))
  const { features } = await read('public/terrain/pringle_bay_osm.geojson')
  const m = await read('public/terrain/terrain_meta.json')
  const xy = ([lon, lat]) => [
    ((lon - m.minLon) / (m.maxLon - m.minLon) - 0.5) * m.widthMeters,
    (0.5 - (lat - m.minLat) / (m.maxLat - m.minLat)) * m.depthMeters,
  ]
  const lines = features.filter((f) => f.geometry.type === 'LineString')
  const junction = (predicate) =>
    new Set(lines.filter((f) => predicate(f.properties)).flatMap((f) => f.geometry.coordinates.map(String)))
  const start = junction(from),
    end = junction(to)
  const route = new Map()
  for (const f of lines.filter((f) => f.properties.name === road)) {
    const points = f.geometry.coordinates
    for (let i = 1; i < points.length; i++)
      for (const [a, b] of [
        [points[i - 1], points[i]],
        [points[i], points[i - 1]],
      ]) {
        if (!route.has(String(a))) route.set(String(a), [])
        route.get(String(a)).push({ a, b, id: f.id, forward: a === points[i - 1] })
      }
  }
  const starts = [...route.keys()].filter((p) => start.has(p))
  if (northern) starts.sort((a, b) => Number(b.split(',')[1]) - Number(a.split(',')[1]))
  let keyNode = starts[0]
  const seen = new Set(),
    segments = []
  const edgeCount = [...route.values()].reduce((n, edges) => n + edges.length, 0) / 2
  let length = 0
  while (loop ? segments.length < edgeCount : !end.has(keyNode)) {
    seen.add(keyNode)
    const next = route.get(keyNode)?.filter((e) => (loop ? e.forward : !seen.has(String(e.b))))
    if (next?.length !== 1) throw Error('Check road junction topology')
    const { a, b, id } = next[0],
      [x, z] = xy(a),
      [u, v] = xy(b)
    const size = Math.hypot(u - x, v - z)
    segments.push({ id, a, b, x, z, dx: (u - x) / size, dz: (v - z) / size, s: length, size })
    length += size
    keyNode = String(b)
  }
  if (loop && (seen.size !== edgeCount || !seen.has(keyNode))) throw Error('Incomplete loop')
  const clamp = (v, max) => Math.min(max, Math.max(0, v))
  function station(s) {
    const seg = segments.find((g) => s <= g.s + g.size) ?? segments.at(-1)
    const d = clamp(s - seg.s, seg.size)
    const [lon, lat] = seg.a.map((v, i) => v + ((seg.b[i] - v) * d) / seg.size)
    return { s, x: seg.x + seg.dx * d, z: seg.z + seg.dz * d, lat, lon }
  }
  function nearest([x, z]) {
    let best
    for (const g of segments) {
      const t = clamp((x - g.x) * g.dx + (z - g.z) * g.dz, g.size)
      const distance = Math.hypot(x - g.x - g.dx * t, z - g.z - g.dz * t)
      if (!best || distance < best.distance)
        best = { s: g.s + t, distance, side: (x - g.x) * g.dz - (z - g.z) * g.dx > 0 ? 'left' : 'right' }
    }
    return best
  }
  // Test the whole footprint perimeter, including long sides crossing the buffer.
  const buildings = []
  for (const f of features.filter((f) => f.properties.building && f.geometry.type !== 'LineString')) {
    const g = f.geometry
    for (const [ring] of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      const p = ring.map(xy)
      const c = nearest([0, 1].map((i) => p.slice(1).reduce((s, a) => s + a[i], 0) / (p.length - 1)))
      let gap = Infinity
      for (let i = 1; i < p.length; i++) {
        const [x, z] = p[i - 1],
          [u, v] = p[i],
          dx = u - x,
          dz = v - z
        gap = Math.min(gap, nearest(p[i]).distance)
        for (const g of segments) {
          for (const [a, b] of [
            [g.x, g.z],
            [g.x + g.size * g.dx, g.z + g.size * g.dz],
          ]) {
            const t = clamp(((a - x) * dx + (b - z) * dz) / (dx * dx + dz * dz || 1), 1)
            gap = Math.min(gap, Math.hypot(x + t * dx - a, z + t * dz - b))
          }
          const det = dx * g.dz - dz * g.dx
          if (det) {
            const t = ((g.x - x) * g.dz - (g.z - z) * g.dx) / det,
              d = ((g.x - x) * dz - (g.z - z) * dx) / det
            if (t >= 0 && t <= 1 && d >= 0 && d <= g.size) gap = 0
          }
        }
      }
      if (gap <= 40) buildings.push({ ...c, gap, id: f.id, ring })
    }
  }
  buildings.sort((a, b) => a.s - b.s).forEach((b, i) => (b.index = i + 1))
  const count = Math.ceil(length / 24)
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const s = (length * i) / count,
      a = station(s - 6),
      b = station(s + 6)
    return { i, ...station(s), bearing: (360 + (Math.atan2(b.x - a.x, a.z - b.z) * 180) / Math.PI) % 360 }
  })
  console.log({
    length,
    count: points.length,
    buildings: buildings.map(({ id, s, side }) => ({ id, s, side })),
  })
  await mkdir(cache, { recursive: true })
  await writeFile(cache + '/corridor.json', JSON.stringify({ segments, length, buildings, points }, null, 2))
  if (process.argv.includes('--trace') || !existsSync('src/village/' + slug + '-trace.json')) {
    const nodes = [...segments.map((g) => [g.x, g.z]), [points.at(-1).x, points.at(-1).z]]
    await writeFile(
      'src/village/' + slug + '-trace.json',
      JSON.stringify(
        {
          ways: [...new Set(segments.map((g) => g.id))],
          nodes,
          buildings,
          junctions: [segments[0].a, segments.at(-1).b],
        },
        null,
        2,
      ) + '\n',
    )
    if (process.argv.includes('--trace')) return
  }
  let key = process.env.GOOGLE_MAPS_API_KEY
  for (const file of ['.env', 'streetviews.env'])
    if (!key && existsSync(file))
      key = (await readFile(file, 'utf8')).match(/^GOOGLE_MAPS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1]
  if (!key) throw Error('No key found. Check references/' + slug + '_rd/')
  async function request(suffix, params) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(
        'https://maps.googleapis.com/maps/api/streetview' +
          suffix +
          '?' +
          new URLSearchParams({ ...params, key }),
        { signal: AbortSignal.timeout(18000) },
      ).catch(() => null)
      if (r && r.status < 500 && r.status !== 429) return r
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
    }
    throw Error('Street View network failure')
  }
  const manifest = []
  for (const p of points) {
    const base = String(p.i).padStart(2, '0'),
      path = cache + '/' + base + '.json'
    let meta = existsSync(path)
      ? await read(path)
      : await (
          await request('/metadata', {
            location: p.lat + ',' + p.lon,
            radius: 23,
            source: 'outdoor',
          })
        ).json()
    if (retryDefault && meta.status === 'ZERO_RESULTS') {
      meta = await (await request('/metadata', { location: p.lat + ',' + p.lon, radius: 23 })).json()
    }
    if (!['OK', 'ZERO_RESULTS', 'NOT_FOUND'].includes(meta.status))
      throw Error('Metadata status ' + meta.status)
    if (meta.status === 'OK') await writeFile(path, JSON.stringify(meta))
    const record = { ...p, meta, frames: [] }
    if (meta.status === 'OK') {
      const [x, z] = xy([meta.location.lng, meta.location.lat])
      record.camera = { x, z, ...nearest([x, z]) }
      record.frames = await Promise.all(
        [
          ['forward', 0],
          ['left', -90],
          ['right', 90],
        ].map(async ([view, delta]) => {
          const heading = +((p.bearing + delta + 360) % 360).toFixed(2)
          const file = base + '-' + view + '.jpg'
          if (!existsSync(cache + '/' + file)) {
            const r = await request('', {
              pano: meta.pano_id,
              heading,
              size: '640x640',
              fov: 90,
              pitch: 2,
              return_error_code: true,
            })
            if (!r.ok || !r.headers.get('content-type')?.startsWith('image/jpeg'))
              throw Error(file + ' status ' + r.status)
            const bytes = Buffer.from(await r.arrayBuffer())
            if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
              throw Error('Invalid JPEG')
            await writeFile(cache + '/' + file, bytes)
          }
          return { file, view, heading }
        }),
      )
    }
    manifest.push(record)
    console.log(base, Math.round(p.s), meta.status, meta.date, record.camera?.distance.toFixed(1))
    await writeFile(cache + '/manifest.json', JSON.stringify(manifest, null, 2))
  }
}
