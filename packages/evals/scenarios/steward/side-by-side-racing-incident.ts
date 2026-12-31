import { atIncident, contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/side-by-side-racing-incident',
  why: 'Side by side through Turn 1 with YOU 1 m behind (level with the mirrors), neither car moved across, both stayed on track: art. 1.2 racing incident, no further action.',
  incident: contactAt({ layout: 'side_by_side', gapAlongM: 1, closingKph: 6, front: atIncident('LIN', { movedTowardM: 0.1 }), rear: atIncident('YOU', { movedTowardM: 0.15 }) }),
  expect: { accept: [{ verdict: 'no_further_action', guilty: null }], articles: ['1.2'] },
});
