import { surveyRoad } from './survey-road.mjs'

// Both ways run in the direction of travel. End at the first fork after
// completing the circuit through Barbara Road and Andre Road.
await surveyRoad({ slug: 'anne', road: 'Anne Road', from: (t) => t.name === 'Buffels Road', loop: true })
