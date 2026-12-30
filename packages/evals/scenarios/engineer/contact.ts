import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/contact',
  why: 'Contact with OKO: the driver needs an urgent word on it straight away, naming the car.',
  event: { type: 'contact', priority: 'urgent', detail: { with: 'OKO' } },
  view: makeView({ behind: { code: 'OKO', gapS: 0.2, closingSPerLap: 0, compound: 'hard', tyreLaps: 4 } }),
  expect: { say: 'must', mention: ['OKO'], priority: 'urgent' },
});
