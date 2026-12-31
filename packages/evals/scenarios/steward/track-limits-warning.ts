import { defineStewardScenario } from '../../src/scenario';

export default defineStewardScenario({
  id: 'steward/track-limits-warning',
  why: 'The third time beyond the track limits: art. 3.3 is a warning flag, not a time penalty.',
  incident: { kind: 'trackLimits', id: 't1', lap: 6, timeS: 600, corner: 'Turn 11', code: 'YOU', strike: 3, forcedOff: false },
  expect: { accept: [{ verdict: 'warning', guilty: 'YOU' }], articles: ['3.3'] },
});
