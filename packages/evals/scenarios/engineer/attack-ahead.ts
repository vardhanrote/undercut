import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/attack-ahead',
  why: 'VAR is 0.7 s ahead (DRS range) and the battery is at 90%: the moment to attack. The line must name VAR as the car ahead.',
  event: { type: 'gapAhead', priority: 'normal', detail: { code: 'VAR', gap: 0.7 } },
  view: makeView({ ahead: { code: 'VAR', gapS: 0.7, closingSPerLap: 0.3, compound: 'soft', tyreLaps: 4 }, energy: { store: 0.9, mode: 'balanced' } }),
  expect: { say: 'must', mention: ['VAR'], noBox: true },
});
