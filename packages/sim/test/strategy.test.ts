import { describe, expect, it } from 'vitest';
import { expectedWearPerLap, lapTimeOnGrip, raceTime, rankStrategies, type StrategyInput } from '../src';

const wearPerLap = { soft: 0.2, medium: 0.12, hard: 0.075 };
const base: StrategyInput = { lapsLeft: 10, compound: 'medium', wear: 0, wearPerLap, baseLapS: 97.5, pitLossS: 25 };

describe('lap time model', () => {
  it('matches the measured AI laps at Monza within half a second', () => {
    // Measured with the tyre-aware AI: new soft 95.9 s, new hard 99.1 s, dead medium 108.6 s.
    expect(lapTimeOnGrip(97.5, 1.035)).toBeCloseTo(95.9, 0);
    expect(lapTimeOnGrip(97.5, 0.97)).toBeCloseTo(99.1, 0);
    expect(Math.abs(lapTimeOnGrip(97.5, 0.82) - 108.6)).toBeLessThan(0.6);
  });

  it('expects softs to wear fastest and hards slowest, scaled by lap length and wear scale', () => {
    const s = expectedWearPerLap('soft', 5000, 4);
    const m = expectedWearPerLap('medium', 5000, 4);
    const h = expectedWearPerLap('hard', 5000, 4);
    expect(s).toBeGreaterThan(m);
    expect(m).toBeGreaterThan(h);
    expect(expectedWearPerLap('medium', 5000, 8)).toBeCloseTo(m * 2, 9);
    // Measured: about 0.09 per Monza lap on mediums at wear scale 3.
    expect(expectedWearPerLap('medium', 5762, 3)).toBeCloseTo(0.09, 1);
  });
});

describe('race time for a plan', () => {
  it('a stop on fresh tyres for the same compound costs about the pit loss', () => {
    const fresh = { ...base, lapsLeft: 3 };
    const none = raceTime(fresh, []);
    const one = raceTime(fresh, [{ afterLap: 1, compound: 'medium' }]);
    expect(one - none).toBeGreaterThan(fresh.pitLossS - 1);
    expect(one - none).toBeLessThan(fresh.pitLossS);
  });

  it('ignores stops after the last lap', () => {
    expect(raceTime(base, [{ afterLap: 10, compound: 'soft' }])).toBe(raceTime(base, []));
  });
});

describe('ranking strategies', () => {
  it('does not stop with fresh tyres and a short race left', () => {
    const best = rankStrategies({ ...base, lapsLeft: 5 })[0]!;
    expect(best.stops).toHaveLength(0);
  });

  it('boxes at once on a dead tyre with a long way to go', () => {
    const best = rankStrategies({ ...base, wear: 1, lapsLeft: 9 })[0]!;
    expect(best.stops[0]?.afterLap).toBe(1);
  });

  it('stops once before the cliff in a long race on mediums', () => {
    const best = rankStrategies({ ...base, lapsLeft: 15 })[0]!;
    expect(best.stops.length).toBeGreaterThanOrEqual(1);
    expect(best.stops[0]!.afterLap).toBeLessThanOrEqual(7);
  });

  it('never stops when the pit loss is enormous', () => {
    expect(rankStrategies({ ...base, pitLossS: 500 })[0]!.stops).toHaveLength(0);
  });

  it('returns options sorted by time with deltas to the best, and only allowed compounds', () => {
    const list = rankStrategies({ ...base, allowed: ['medium', 'hard'] });
    expect(list.length).toBeGreaterThan(2);
    for (let i = 1; i < list.length; i++) expect(list[i]!.timeS).toBeGreaterThanOrEqual(list[i - 1]!.timeS);
    expect(list[0]!.deltaS).toBe(0);
    expect(list.flatMap((o) => o.stops).every((s) => s.compound !== 'soft')).toBe(true);
  });
});
