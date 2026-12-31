import { defineRivalScenario, makeView } from '../../src/scenario';

const base = makeView({ lap: 6, totalLaps: 15 });

export default defineRivalScenario({
  id: 'rival/far-rival-not-watched',
  why: 'LIN, 5.5 s ahead on 9-lap-old softs, will box soon, but at 5.5 s it is outside the 4 s range where its stop swaps places with us: predict it, do not flag it. FER, 9.8 s up the road, is outside the 8 s window and must not be predicted at all.',
  event: { type: 'pitWindow', priority: 'normal', detail: { plan: '1 stop: hards' } },
  view: {
    ...base,
    field: base.field.map((c) =>
      c.code === 'LIN' ? { ...c, compound: 'soft', tyreLaps: 9, gapToPlayerS: -5.5 } : c.code === 'VAR' ? { ...c, compound: 'medium', tyreLaps: 2, stops: 1 } : c.code === 'FER' ? { ...c, compound: 'soft', tyreLaps: 9 } : c,
    ),
  },
  expect: { watch: null, rivals: [{ code: 'LIN', pitWithin: 2 }], absent: ['FER'] },
});
