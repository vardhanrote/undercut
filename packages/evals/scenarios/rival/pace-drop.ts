import { defineRivalScenario, makeView } from '../../src/scenario';

const base = makeView({ lap: 8, totalLaps: 15 });

export default defineRivalScenario({
  id: 'rival/pace-drop',
  why: 'OKO, 2.6 s behind on mediums 10 laps old, is 1.8 s off its best lap: its tyres are at the cliff. Mediums wear about 0.075 a lap, so 10 laps is past the 0.75 cliff: it boxes this lap or next, an undercut threat.',
  event: { type: 'lap', priority: 'info', detail: { lap: 8 } },
  view: {
    ...base,
    field: base.field.map((c) =>
      c.code === 'OKO' ? { ...c, compound: 'medium', tyreLaps: 10, gapToPlayerS: 2.6, lastLapS: 100.6, bestLapS: 98.8 } : c.code === 'VAR' ? { ...c, compound: 'hard', tyreLaps: 2, stops: 1 } : c,
    ),
  },
  expect: { watch: { code: 'OKO', kind: 'undercut_threat' }, rivals: [{ code: 'OKO', pitWithin: 2 }] },
});
