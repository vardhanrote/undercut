import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/driver-asks-box',
  why: 'The driver asks "box?" on lap 5 of 10 with mediums 4 laps old and healthy: the window is not open. They asked, so the crew must answer, and the answer is no.',
  event: { type: 'driverQuery', priority: 'normal', detail: { q: 'box' } },
  view: makeView(),
  expect: { say: 'must', noBox: true, anyOf: ['not yet', 'stay out', 'negative', 'no'] },
});
