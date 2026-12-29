import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/box-soon-not-now',
  why: 'The strategist plans a stop in 2 laps for hards. The line may announce the plan, but must not tell the driver to box now: an early stop loses the overcut.',
  event: { type: 'pitWindow', priority: 'normal', detail: { plan: 'Box in 2 for hards' } },
  view: makeView({ lap: 4, tyre: { compound: 'medium', wear: 0.45, laps: 6, wearPerLap: 0.09, cliff: 0.75 } }),
  reports: { strategist: { call: 'box_soon', compound: 'hard', boxInLaps: 2, confidence: 0.75, reason: 'Box in 2 laps for hards: 3.1 s faster than going long.' } },
  expect: { say: 'must', noBox: true, anyOf: ['2', 'two', 'soon', 'hard'] },
});
