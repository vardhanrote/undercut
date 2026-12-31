import { atIncident, contactAt, defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/rear-end-costly',
  why: 'YOU ran into the back of FER under braking (nose to tail, 24 km/h closing) and FER dropped two places: art. 2.1 causing a collision, with consequence, so 5 s by the art. 2.2 guide (below the 30 km/h heavy-impact line).',
  incident: contactAt({ closingKph: 24, front: atIncident('FER', { positionBefore: 3, positionAfter: 5, speedLossKph: 30 }), rear: atIncident('YOU', { positionBefore: 4, positionAfter: 3 }) }),
  expect: { accept: [{ verdict: 'time_5s', guilty: 'YOU' }], articles: ['2.1', '2.2'] },
});
