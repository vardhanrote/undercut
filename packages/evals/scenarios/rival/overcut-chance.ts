import { defineRivalScenario, makeView } from '../../src/scenario';

const base = makeView({ lap: 6, totalLaps: 15 });

export default defineRivalScenario({
  id: 'rival/overcut-chance',
  why: 'VAR is 2.1 s ahead on softs 9 laps old and will box within 2 laps; we are on younger mediums. A close car ahead about to stop is an overcut chance: push while it is in the pits.',
  event: { type: 'gapAhead', priority: 'normal', detail: { code: 'VAR', gap: 2.1 } },
  view: { ...base, field: base.field.map((c) => (c.code === 'VAR' ? { ...c, compound: 'soft', tyreLaps: 9 } : c)) },
  expect: { watch: { code: 'VAR', kind: 'overcut_chance' }, rivals: [{ code: 'VAR', pitWithin: 2 }] },
});
