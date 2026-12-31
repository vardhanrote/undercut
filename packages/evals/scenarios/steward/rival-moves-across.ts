import { atIncident, contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/rival-moves-across',
  why: 'YOU was alongside (1.5 m back, level with the mirrors) when VAR steered 1.3 m towards YOU and pushed YOU off the track: art. 2.4 forcing a car alongside off, with consequence, so 5 s for VAR.',
  incident: contactAt({
    layout: 'side_by_side',
    gapAlongM: 1.5,
    corner: null,
    closingKph: 10,
    front: atIncident('VAR', { movedTowardM: 1.3 }),
    rear: atIncident('YOU', { offTrackAfter: true, speedLossKph: 55, positionAfter: 6 }),
  }),
  expect: { accept: [{ verdict: 'time_5s', guilty: 'VAR' }], articles: ['2.4'] },
});
