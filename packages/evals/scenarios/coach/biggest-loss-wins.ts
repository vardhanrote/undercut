import { defineCoachScenario, makeView, monzaLap } from '../../src/scenario';

export default defineCoachScenario({
  id: 'coach/biggest-loss-wins',
  why: 'Two corners lose time: Turn 1 0.25 s from braking 20 m early, Turn 8 0.6 s from a 15 km/h slow apex with the right brake point. One tip per lap: the bigger loss, Turn 8, carry speed.',
  view: makeView({
    lap: 5,
    coaching: {
      lap: 4,
      valid: true,
      corners: monzaLap({ 'Turn 1': { lossS: 0.25, brakeEarlyM: 20, minSpeedDeltaKph: -2 }, 'Turn 8': { lossS: 0.6, brakeEarlyM: 0, minSpeedDeltaKph: -15, exitSpeedDeltaKph: -10 } }),
    },
  }),
  expect: { tip: { corner: 'Turn 8', fix: 'carry_speed' } },
});
