import { contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/rear-end-light',
  why: 'YOU touched the back of FER at 15 km/h, nobody lost a place, left the track or lost real speed: art. 2.2 light contact without consequence is a warning (no further action is defensible too, art. 1.3).',
  incident: contactAt({ closingKph: 15 }),
  expect: { accept: [{ verdict: 'warning', guilty: 'YOU' }, { verdict: 'no_further_action', guilty: null }], articles: ['2.1', '2.2'] },
});
