import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/cliff-soon',
  why: 'Mediums at 0.66 wear lose 0.075 a lap: about 1 lap to the 0.75 cliff. The driver must hear about the tyres; boxing is the strategist\'s decision, not this line.',
  event: { type: 'cliffSoon', priority: 'normal', detail: { lapsToCliff: 1.2 } },
  view: makeView({ lap: 7, tyre: { compound: 'medium', wear: 0.66, laps: 8, wearPerLap: 0.075, cliff: 0.75 } }),
  expect: { say: 'must', anyOf: ['tyre', 'grip', 'rear', 'front', 'cliff'] },
});
