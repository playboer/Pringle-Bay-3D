import { surveyRoad } from './survey-road.mjs'
import { readFile, writeFile } from 'node:fs/promises'

const roads = [
  ['Vivian', 'William Avenue', 'Jally Road'],
  ['Susan', 'Vivian Road', 'Jally Road'],
  ['Jally', 'Susan Road', 'Peter Road'],
  ['Sidney', 'Boundary Road', 'Jally Road'],
]
async function trace(slug) {
  return JSON.parse(await readFile('src/village/' + slug + '-trace.json', 'utf8'))
}
const owners = new Map()
for (const slug of ['hangklip', 'buffels', 'anne']) {
  for (const plot of (await trace(slug)).buildings) owners.set(plot.id, { slug, protected: true })
}
for (const [name, start, end] of roads) {
  const slug = name.toLowerCase()
  await surveyRoad({
    slug,
    retryDefault: true,
    road: name + ' Road',
    from: (t) => t.name === start,
    to: (t) => t.name === end,
  })
  for (const { id, distance, index } of (await trace(slug)).buildings) {
    const previous = owners.get(id)
    if (!previous || (!previous.protected && distance < previous.distance))
      owners.set(id, { slug, distance, index })
  }
}
for (const [name] of roads) {
  const slug = name.toLowerCase(),
    data = await trace(slug)
  for (const b of data.buildings) b.owner = owners.get(b.id).slug
  await writeFile('src/village/' + slug + '-trace.json', JSON.stringify(data, null, 2) + '\n')
}
