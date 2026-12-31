import { defineCoachScenario, makeView, monzaLap } from '../../src/scenario';

export default defineCoachScenario({
  id: 'coach/clean-lap',
  why: 'Every corner is within a tenth of the reference lap: there is nothing worth a radio call, so no tip.',
  view: makeView({ lap: 5, coaching: { lap: 4, valid: true, corners: monzaLap() } }),
  expect: { tip: null },
});
