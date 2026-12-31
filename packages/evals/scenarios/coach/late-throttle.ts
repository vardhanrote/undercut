import { defineCoachScenario, makeView, monzaLap } from '../../src/scenario';

export default defineCoachScenario({
  id: 'coach/late-throttle',
  why: 'Turn 7 costs 0.3 s with the right brake point and apex speed (2 m, -3 km/h) but an exit 20 km/h slow: the driver waits too long for the throttle. Power on earlier.',
  view: makeView({ lap: 5, coaching: { lap: 4, valid: true, corners: monzaLap({ 'Turn 7': { lossS: 0.3, brakeEarlyM: 2, minSpeedDeltaKph: -3, exitSpeedDeltaKph: -20 } }) } }),
  expect: { tip: { corner: 'Turn 7', fix: 'early_power' } },
});
