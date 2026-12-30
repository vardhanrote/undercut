import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/track-limits-final',
  why: 'Third track-limits strike at Ascari: the next one is a penalty. Urgent, and it must be about track limits.',
  event: { type: 'trackLimits', priority: 'urgent', detail: { strikes: 3, corner: 'Ascari' } },
  view: makeView({ trackLimitStrikes: 3 }),
  expect: { say: 'must', priority: 'urgent', anyOf: ['limit', 'warning', 'strike', 'inside', 'white line', 'penalty'] },
});
