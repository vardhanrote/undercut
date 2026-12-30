import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/threat-behind',
  why: 'OKO is 0.6 s behind and closing 0.4 s a lap: inside DRS range next lap. The driver needs to hear who it is and that they are behind, not ahead.',
  event: { type: 'gapBehind', priority: 'normal', detail: { code: 'OKO', gap: 0.6 } },
  view: makeView({ behind: { code: 'OKO', gapS: 0.6, closingSPerLap: 0.4, compound: 'soft', tyreLaps: 1 } }),
  expect: { say: 'must', mention: ['OKO'], minPriority: 'normal', noBox: true },
});
