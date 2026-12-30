import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/rival-pitted-close',
  why: 'VAR, 2.1 s ahead, has pitted for softs: an undercut attempt. The driver must hear that VAR pitted; whether to respond is the strategist\'s call, not a reflex box.',
  event: { type: 'rivalPitted', priority: 'normal', detail: { code: 'VAR', compound: 'soft' } },
  view: makeView(),
  expect: { say: 'must', mention: ['VAR'] },
});
