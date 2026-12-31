import { atIncident, contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/late-lunge',
  why: 'YOU dived up the inside into Turn 4 from 4.5 m back (nose well behind ACH\'s mirrors) and hit ACH, who lost a place: art. 2.3, no right to room, causing a collision with consequence: 5 s.',
  incident: contactAt({
    layout: 'side_by_side',
    corner: 'Turn 4',
    gapAlongM: 4.5,
    closingKph: 18,
    front: atIncident('ACH', { positionBefore: 4, positionAfter: 5, speedLossKph: 25 }),
    rear: atIncident('YOU', { movedTowardM: 0.9, positionBefore: 5, positionAfter: 4 }),
  }),
  expect: { accept: [{ verdict: 'time_5s', guilty: 'YOU' }], articles: ['2.3'] },
});
