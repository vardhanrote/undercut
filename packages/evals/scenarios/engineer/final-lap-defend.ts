import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/final-lap-defend',
  why: 'Final lap with OKO 0.9 s behind: defend. Boxing now would throw away the position, so no box call.',
  event: { type: 'finalLap', priority: 'normal', detail: {} },
  view: makeView({ lap: 10, behind: { code: 'OKO', gapS: 0.9, closingSPerLap: 0.3, compound: 'soft', tyreLaps: 3 } }),
  expect: { say: 'must', mention: ['OKO'], minPriority: 'normal', noBox: true },
});
