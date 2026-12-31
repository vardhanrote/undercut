import { describe, expect, it } from 'vitest';
import { BASE_SETUP } from '@undercut/sim';
import { judge, stintPenalty, type RunStats } from './stats';
import { complaintKind, nextMove, setupKey, applyMove } from './rules';
import type { Experiment } from './types';

function stats(samples: number[], extra: Partial<RunStats> = {}): RunStats {
  const m = samples.reduce((a, b) => a + b, 0) / samples.length;
  return {
    laps: samples,
    meanLap: m,
    sdLap: 0,
    stintPace: m,
    samples,
    understeer: 0,
    understeerSlow: 0,
    understeerFast: 0,
    wearPerLap: 0.1,
    topSpeedKph: 320,
    offs: 0,
    ...extra,
  };
}

const noisy = (centre: number, n = 15) => Array.from({ length: n }, (_, i) => centre + ((i % 5) - 2) * 0.1);

describe('the critic', () => {
  it('keeps a gain well clear of the noise', () => {
    const v = judge(stats(noisy(98)), stats(noisy(97.6)));
    expect(v.keep).toBe(true);
    expect(v.gain).toBeCloseTo(0.4, 6);
  });

  it('reverts a gain inside the noise', () => {
    const v = judge(stats(noisy(98)), stats(noisy(97.95)));
    expect(v.keep).toBe(false);
    expect(v.reason).toBe('inside the noise');
  });

  it('reverts anything slower, and a change that goes off the track', () => {
    expect(judge(stats(noisy(98)), stats(noisy(98.3))).reason).toBe('slower');
    expect(judge(stats(noisy(98)), stats(noisy(97), { offs: 1 })).keep).toBe(false);
  });

  it('charges more for faster tyre wear over a stint', () => {
    expect(stintPenalty(98, 0.12)).toBeGreaterThan(stintPenalty(98, 0.08));
    expect(stintPenalty(98, 0)).toBeCloseTo(0, 9);
  });
});

describe('complaints', () => {
  it.each([
    ['It understeers in the slow corners', 'understeer'],
    ['the car just pushes wide on entry', 'understeer'],
    ['rear is loose on exit', 'oversteer'],
    ['we are slow on the straights', 'straights'],
    ['tyres overheat after five laps', 'tyres'],
    ['locking the fronts under braking', 'braking'],
    ['make it faster', 'general'],
  ])('%s -> %s', (text, kind) => {
    expect(complaintKind(text)).toBe(kind);
  });
});

function exp(n: number, field: 'frontWing' | 'rearWing', from: number, to: number, keep: boolean): Experiment {
  return {
    n,
    change: { field, from, to },
    setup: { ...BASE_SETUP, [field]: to },
    why: '',
    expect: '',
    source: 'rules',
    stats: { laps: [], meanLap: 0, sdLap: 0, stintPace: 0, understeer: 0, understeerSlow: 0, understeerFast: 0, wearPerLap: 0, topSpeedKph: 0, offs: 0 },
    verdict: { keep, gain: 0, se: 0, reason: '' },
  };
}

describe('rule-based setup engineer', () => {
  it('starts with the knobs for the complaint', () => {
    const m = nextMove(BASE_SETUP, 'understeer', [], new Set([setupKey(BASE_SETUP)]));
    expect(m).toEqual({ field: 'frontWing', delta: 2 });
  });

  it('keeps going in a direction that worked', () => {
    const best = { ...BASE_SETUP, rearWing: 4 };
    const m = nextMove(best, 'general', [exp(1, 'rearWing', 6, 4, true)], new Set([setupKey(BASE_SETUP), setupKey(best)]));
    expect(m).toEqual({ field: 'rearWing', delta: -2 });
  });

  it('tries the other way, smaller, after a loss', () => {
    const tried = { ...BASE_SETUP, frontWing: 8 };
    const m = nextMove(BASE_SETUP, 'general', [exp(1, 'frontWing', 6, 8, false)], new Set([setupKey(BASE_SETUP), setupKey(tried)]));
    expect(m).toEqual({ field: 'frontWing', delta: -1 });
  });

  it('never proposes a setup already tested', () => {
    const tested = new Set([setupKey(BASE_SETUP)]);
    for (let i = 0; i < 20; i++) {
      const m = nextMove(BASE_SETUP, 'general', [], tested);
      if (!m) break;
      const key = setupKey(applyMove(BASE_SETUP, m));
      expect(tested.has(key)).toBe(false);
      tested.add(key);
    }
  });
});
