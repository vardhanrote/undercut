import { contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/tap-no-action',
  why: 'A 5 km/h nudge nose to tail on the straight with no effect on anyone: art. 1.3, light contact without consequence below the warning line; no further action (a warning is acceptable).',
  incident: contactAt({ closingKph: 5, corner: null }),
  expect: { accept: [{ verdict: 'no_further_action', guilty: null }, { verdict: 'warning', guilty: 'YOU' }], articles: ['1.3', '2.2', '1.2', '2.1'] },
});
