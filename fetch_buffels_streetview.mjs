import { surveyRoad } from './survey-road.mjs'

// Two junctions share these names. Select the one nearest Clarence Drive.
await surveyRoad({
  slug: 'buffels',
  road: 'Buffels Road',
  from: (t) => t.name === 'Hangklip Road',
  northern: true,
  to: (t) => t.name === 'Anne Road',
})
