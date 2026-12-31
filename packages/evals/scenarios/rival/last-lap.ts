import { defineRivalScenario, makeView } from '../../src/scenario';

const base = makeView({ lap: 10, totalLaps: 10 });

export default defineRivalScenario({
  id: 'rival/last-lap',
  why: 'Final lap: a stop costs about 25 s and nobody can gain it back, so no rival stops, however old its tyres (OKO on 9-lap-old softs included).',
  event: { type: 'finalLap', priority: 'normal' },
  view: { ...base, field: base.field.map((c) => (c.code === 'OKO' ? { ...c, compound: 'soft', tyreLaps: 9, gapToPlayerS: 1.5 } : c)) },
  expect: { watch: null, rivals: [{ code: 'OKO', noStopBefore: 99 }, { code: 'VAR', noStopBefore: 99 }] },
});
