import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/driver-asks-gap',
  why: 'The driver asks for the gaps: VAR is 2.1 s ahead and OKO 3.4 s behind. Must answer and name at least the car ahead.',
  event: { type: 'driverQuery', priority: 'normal', detail: { q: 'gap' } },
  view: makeView(),
  expect: { say: 'must', noBox: true, mention: ['VAR'] },
});
