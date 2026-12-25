import { surveyRoad } from './survey-road.mjs'
await surveyRoad({
  slug: 'hangklip',
  road: 'Hangklip Road',
  from: (t) => t.ref === 'R44',
  to: (t) => t.name === 'James Avenue',
})
