import { atIncident, contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/rear-end-heavy',
  why: 'A 45 km/h nose-to-tail hit that pushed MOR off the track: art. 2.2 heavy impact (above about 30 km/h) with consequence is 10 s.',
  incident: contactAt({ closingKph: 45, corner: 'Turn 4', front: atIncident('MOR', { offTrackAfter: true, speedLossKph: 80, positionAfter: 6 }), rear: atIncident('YOU', { positionBefore: 5, positionAfter: 4 }) }),
  expect: { accept: [{ verdict: 'time_10s', guilty: 'YOU' }], articles: ['2.1', '2.2'] },
});
