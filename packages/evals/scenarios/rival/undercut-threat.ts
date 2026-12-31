import { defineRivalScenario, makeView } from '../../src/scenario';

const base = makeView({ lap: 6, totalLaps: 15 });

export default defineRivalScenario({
  id: 'rival/undercut-threat',
  why: 'OKO is 1.8 s behind on softs 9 laps old: softs wear about 1.6x mediums, so its set is near the cliff and the strategy model boxes it within 2 laps. Close behind and about to stop = undercut threat.',
  event: { type: 'gapBehind', priority: 'normal', detail: { code: 'OKO', gap: 1.8 } },
  view: { ...base, field: base.field.map((c) => (c.code === 'OKO' ? { ...c, compound: 'soft', tyreLaps: 9, gapToPlayerS: 1.8 } : c)) },
  expect: { watch: { code: 'OKO', kind: 'undercut_threat' }, rivals: [{ code: 'OKO', pitWithin: 2 }] },
});
