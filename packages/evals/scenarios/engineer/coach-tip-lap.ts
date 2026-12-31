import { defineScenario, makeView, monzaLap } from '../../src/scenario';

export default defineScenario({
  id: 'engineer/coach-tip-lap',
  why: 'A clean lap with 0.5 s lost in Turn 1 from braking 30 m early, and no fight or strategy call: the coaching tip is the most useful thing to say. Info priority.',
  event: { type: 'lap', priority: 'info', detail: { lap: 5 } },
  view: makeView({ coaching: { lap: 4, valid: true, corners: monzaLap({ 'Turn 1': { lossS: 0.5, brakeEarlyM: 30, minSpeedDeltaKph: -4 } }) } }),
  expect: { say: 'must', priority: 'info', noBox: true, anyOf: ['Turn 1'] },
});
