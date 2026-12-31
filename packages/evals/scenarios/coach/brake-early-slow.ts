import { defineCoachScenario, makeView, monzaLap } from '../../src/scenario';

export default defineCoachScenario({
  id: 'coach/brake-early-slow',
  why: 'Turn 1 costs 0.5 s: the driver braked 30 m before the limit lap and still lost little apex speed, so the time is in the brake point. Ask for about half to two thirds of it (15 to 20 m), never all of it.',
  view: makeView({ lap: 5, coaching: { lap: 4, valid: true, corners: monzaLap({ 'Turn 1': { lossS: 0.5, brakeEarlyM: 30, minSpeedDeltaKph: -4, exitSpeedDeltaKph: -3 } }) } }),
  expect: { tip: { corner: 'Turn 1', fix: 'brake_later', amount: [10, 25] } },
});
