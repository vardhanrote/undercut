import { defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/track-limits-penalty',
  why: 'The fourth time beyond the track limits, after the warning: art. 3.4 gives 5 s.',
  incident: { kind: 'trackLimits', id: 't1', lap: 8, timeS: 800, corner: 'Turn 1', code: 'YOU', strike: 4, forcedOff: false },
  expect: { accept: [{ verdict: 'time_5s', guilty: 'YOU' }], articles: ['3.4'] },
});
