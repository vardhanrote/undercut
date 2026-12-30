import { defineScenario, makeView } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/stay-out-in-window',
  why: 'The pit window is open but the strategist says stay out: mediums at 0.30 wear have about 6 laps left and only 6 remain. A "box" here would cost a 25.4 s stop for nothing.',
  event: { type: 'pitWindow', priority: 'normal', detail: { plan: 'No stop' } },
  view: makeView(),
  reports: { strategist: { call: 'stay_out', compound: null, boxInLaps: null, confidence: 0.85, reason: 'Mediums last to the flag; a stop loses 25.4 s and P5.' } },
  expect: { say: 'may', noBox: true },
});
