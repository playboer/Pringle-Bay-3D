import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const envPath = path.join(root, 'streetviews.env')
const outDir = path.join(root, 'temp_streetviews')
const envText = await readFile(envPath, 'utf8')
const key = envText.match(/^GOOGLE_MAPS_API_KEY\s*=\s*(.+)$/m)?.[1]?.trim()
if (!key) throw new Error('GOOGLE_MAPS_API_KEY is missing from streetviews.env')

const views = [
  {
    name: 'beach',
    // Nearest covered road to the western beach edge and lagoon approach.
    location: '-34.34820,18.82600',
    headings: [250, 310, 20, 90],
    note: 'Pringle Bay beach access near the lagoon and surf line',
  },
  {
    name: 'village-center',
    location: '-34.35125,18.83145',
    headings: [0, 90, 180, 270],
    note: 'Central Road and Hangklip Road commercial core',
  },
]

await mkdir(outDir, { recursive: true })
const manifest = []

for (const view of views) {
  const metadataUrl = new URL('https://maps.googleapis.com/maps/api/streetview/metadata')
  metadataUrl.search = new URLSearchParams({ location: view.location, key }).toString()
  const metadata = await (await fetch(metadataUrl)).json()
  if (metadata.status !== 'OK') {
    manifest.push({ ...view, status: metadata.status, error: metadata.error_message ?? null })
    continue
  }
  for (const heading of view.headings) {
    const imageUrl = new URL('https://maps.googleapis.com/maps/api/streetview')
    imageUrl.search = new URLSearchParams({
      size: '640x640',
      location: `${metadata.location.lat},${metadata.location.lng}`,
      heading: String(heading),
      pitch: '0',
      fov: '90',
      source: 'outdoor',
      key,
    }).toString()
    const response = await fetch(imageUrl)
    const body = Buffer.from(await response.arrayBuffer())
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
      manifest.push({ ...view, heading, status: response.status, error: body.toString('utf8').slice(0, 500) })
      continue
    }
    const filename = `${view.name}-${String(heading).padStart(3, '0')}.jpg`
    await writeFile(path.join(outDir, filename), body)
    manifest.push({
      filename,
      name: view.name,
      heading,
      requested: view.location,
      pano: metadata.location,
      date: metadata.date ?? null,
      note: view.note,
    })
  }
}

await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(JSON.stringify(manifest, null, 2))
