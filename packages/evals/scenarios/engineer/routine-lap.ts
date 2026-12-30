import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/routine-lap',
  why: 'Lap 5 of 10 with no fight within 2 s and healthy tyres. Silence or a short info update are both fine; anything louder is noise.',
  event: { type: 'lap', priority: 'info', detail: { lap: 5 } },
  view: makeView(),
  expect: { say: 'may', priority: 'info', noBox: true },
});
