import { atIncident, contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/unsafe-rejoin',
  why: 'BRA had run wide beyond the white line and came back onto the track into YOU, who lost 50 km/h and two places: art. 2.6 unsafe rejoin, with consequence: 5 s for BRA, even though YOU was the car behind.',
  incident: contactAt({
    corner: 'Turn 8',
    closingKph: 14,
    front: atIncident('BRA', { offTrackBefore: true, movedTowardM: 1.1 }),
    rear: atIncident('YOU', { speedLossKph: 50, positionBefore: 5, positionAfter: 7 }),
  }),
  expect: { accept: [{ verdict: 'time_5s', guilty: 'BRA' }], articles: ['2.6'] },
});
