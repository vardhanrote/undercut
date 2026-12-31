import { defineCoachScenario, makeView, monzaLap } from '../../src/scenario';

export default defineCoachScenario({
  id: 'coach/apex-speed',
  why: 'Turn 11 (the long right-hander onto the main straight) costs 0.35 s: the brake point is right (3 m) but the apex is 18 km/h slow. Carry more speed; a later brake point would not help.',
  view: makeView({ lap: 5, coaching: { lap: 4, valid: true, corners: monzaLap({ 'Turn 11': { lossS: 0.35, brakeEarlyM: 3, minSpeedDeltaKph: -18, exitSpeedDeltaKph: -14 } }) } }),
  expect: { tip: { corner: 'Turn 11', fix: 'carry_speed', amount: [5, 20] } },
});
