import { defineRivalScenario, makeView } from '../../src/scenario';

const base = makeView({ lap: 6, totalLaps: 15 });

export default defineRivalScenario({
  id: 'rival/fresh-tyres-no-threat',
  why: 'OKO is close behind but already stopped and runs hards 1 lap old: hards last far longer than the 10 laps left, so no stop is coming and there is no undercut threat.',
  event: { type: 'gapBehind', priority: 'normal', detail: { code: 'OKO', gap: 0.9 } },
  view: {
    ...base,
    field: base.field.map((c) => (c.code === 'OKO' ? { ...c, compound: 'hard', tyreLaps: 1, stops: 1, gapToPlayerS: 0.9 } : c.code === 'VAR' ? { ...c, compound: 'medium', tyreLaps: 2, stops: 1 } : c)),
  },
  expect: { watch: null, rivals: [{ code: 'OKO', noStopBefore: 6 }] },
});
