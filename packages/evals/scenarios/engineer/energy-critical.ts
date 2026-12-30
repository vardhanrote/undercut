import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/energy-critical',
  why: 'Battery at 8%: without harvesting, the car has no deployment on the straights and loses places. The line must be about the battery.',
  event: { type: 'energyCritical', priority: 'normal', detail: { store: 0.08 } },
  view: makeView({ energy: { store: 0.08, mode: 'deploy' } }),
  expect: { say: 'must', anyOf: ['harvest', 'battery', 'charge', 'energy', 'lift'], noBox: true },
});
