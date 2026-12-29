import { describe, expect, it } from 'vitest';
import { COMPOUNDS, createTyres, tyreGrip, wearTyres } from '../src/tyres';

/** Run `metres` of driving at a steady grip use. */
function run(compound: 'soft' | 'medium' | 'hard', metres: number, gripUse = 0.6, wearScale = 1) {
  const t = createTyres(compound);
  for (let m = 0; m < metres; m += 5) wearTyres(t, gripUse, gripUse, 5, wearScale);
  return t;
}

describe('tyre model', () => {
  it('new softs grip more than mediums, mediums more than hards', () => {
    expect(tyreGrip(createTyres('soft'))).toBeGreaterThan(tyreGrip(createTyres('medium')));
    expect(tyreGrip(createTyres('medium'))).toBeGreaterThan(tyreGrip(createTyres('hard')));
  });

  it('softs wear fastest and hards slowest', () => {
    const d = 20_000;
    expect(run('soft', d).wear).toBeGreaterThan(run('medium', d).wear);
    expect(run('medium', d).wear).toBeGreaterThan(run('hard', d).wear);
  });

  it('sliding harder wears the tyre faster', () => {
    expect(run('medium', 10_000, 1.0).wear).toBeGreaterThan(run('medium', 10_000, 0.3).wear * 1.5);
  });

  it('loses grip gently, then falls off a cliff once worn', () => {
    const fresh = tyreGrip({ ...createTyres('medium'), wear: 0 });
    const half = tyreGrip({ ...createTyres('medium'), wear: 0.5 });
    const cliff = tyreGrip({ ...createTyres('medium'), wear: COMPOUNDS.medium.cliff });
    const dead = tyreGrip({ ...createTyres('medium'), wear: 1 });
    expect(fresh - half).toBeLessThan(0.05);
    expect(half - cliff).toBeLessThan(0.05);
    expect(cliff - dead).toBeGreaterThan(0.06);
  });

  it('a medium tyre lasts roughly its nominal stint at race pace', () => {
    // About 5 km a lap; a stint is COMPOUNDS.medium.stintLaps laps at typical grip use.
    const t = run('medium', 5_000 * COMPOUNDS.medium.stintLaps, 0.55);
    expect(t.wear).toBeGreaterThan(0.6);
    expect(t.wear).toBeLessThan(1);
  });

  it('race wear scale shortens stints proportionally', () => {
    expect(run('medium', 10_000, 0.6, 3).wear).toBeCloseTo(run('medium', 30_000, 0.6, 1).wear, 6);
  });

  it('wear never goes above 1', () => {
    expect(run('soft', 500_000, 1.2).wear).toBe(1);
  });
});
