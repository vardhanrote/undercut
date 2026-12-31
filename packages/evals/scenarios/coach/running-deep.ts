import { defineCoachScenario, makeView, monzaLap } from '../../src/scenario';

export default defineCoachScenario({
  id: 'coach/running-deep',
  why: 'Turn 4 costs 0.45 s: the driver braked 25 m after the reference point and the apex is 14 km/h slow. Braking too late wrecks the apex: the fix is to brake earlier, not later.',
  view: makeView({ lap: 5, coaching: { lap: 4, valid: true, corners: monzaLap({ 'Turn 4': { lossS: 0.45, brakeEarlyM: -25, minSpeedDeltaKph: -14, exitSpeedDeltaKph: -12 } }) } }),
  expect: { tip: { corner: 'Turn 4', fix: 'brake_earlier' } },
});
