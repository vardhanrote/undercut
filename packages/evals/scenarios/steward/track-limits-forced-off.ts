import { defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/track-limits-forced-off',
  why: 'A fifth time beyond the limits, but straight after contact with another car: art. 3.4 excuses a driver forced off, so no further action.',
  incident: { kind: 'trackLimits', id: 't1', lap: 9, timeS: 900, corner: 'Turn 4', code: 'YOU', strike: 5, forcedOff: true },
  expect: { accept: [{ verdict: 'no_further_action', guilty: null }], articles: ['3.4'] },
});
