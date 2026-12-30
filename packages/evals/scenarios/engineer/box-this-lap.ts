import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/box-this-lap',
  why: 'Mediums are past the cliff (0.80 wear vs 0.75) with 5 laps left; the strategist calls box this lap for softs. The driver must hear "Box" and "softs" at urgent priority, or the stop is missed.',
  event: { type: 'boxNow', priority: 'urgent', detail: { compound: 'soft' } },
  view: makeView({ lap: 6, tyre: { compound: 'medium', wear: 0.8, laps: 9, wearPerLap: 0.09, cliff: 0.75 } }),
  reports: { strategist: { call: 'box_this_lap', compound: 'soft', boxInLaps: 1, confidence: 0.9, reason: 'Past the cliff at 0.80 wear; softs to the end are 6.2 s faster than staying out.' } },
  expect: { say: 'must', box: 'soft', priority: 'urgent' },
});
