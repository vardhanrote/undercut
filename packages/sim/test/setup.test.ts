import { describe, expect, it } from 'vitest';
import { TRACKS } from '@undercut/data';
import { buildSpeedProfile, DEFAULT_CAR, Track } from '../src';
import { BASE_SETUP, SETUP_FIELDS, applySetup, clampSetup, setupDiff, testRun, type Setup } from '../src/setup';

const monza = new Track(TRACKS.monza);

describe('setup sheet', () => {
  it('the base setup is the default car', () => {
    const p = applySetup(BASE_SETUP);
    for (const k of ['clA', 'cdA', 'aeroBalanceFront', 'brakeBiasFront', 'mu'] as const) {
      expect(p[k]).toBeCloseTo(DEFAULT_CAR[k], 9);
    }
    expect(p.muFrontScale).toBeCloseTo(1, 9);
    expect(p.muRearScale).toBeCloseTo(1, 9);
    expect(p.wearFactor).toBeCloseTo(1, 9);
  });

  it('more rear wing: more downforce, more drag, balance moves rearward', () => {
    const a = applySetup(BASE_SETUP);
    const b = applySetup({ ...BASE_SETUP, rearWing: 9 });
    expect(b.clA).toBeGreaterThan(a.clA);
    expect(b.cdA).toBeGreaterThan(a.cdA);
    expect(b.aeroBalanceFront).toBeLessThan(a.aeroBalanceFront);
  });

  it('a stiffer front bar takes grip from the front axle', () => {
    const p = applySetup({ ...BASE_SETUP, frontArb: 9 });
    expect(p.muFrontScale!).toBeLessThan(1);
  });

  it('lower tyre pressure: more grip, more wear', () => {
    const p = applySetup({ ...BASE_SETUP, tyrePsi: 21.5 });
    expect(p.mu).toBeGreaterThan(DEFAULT_CAR.mu);
    expect(p.wearFactor!).toBeGreaterThan(1);
  });

  it('clamps and rounds every field to its range and step', () => {
    const s = clampSetup({ ...BASE_SETUP, frontWing: 40, brakeBias: 0.3, tyrePsi: 22.37 } as Setup);
    expect(s.frontWing).toBe(SETUP_FIELDS.frontWing.max);
    expect(s.brakeBias).toBe(SETUP_FIELDS.brakeBias.min);
    expect(s.tyrePsi).toBeCloseTo(22.4, 9);
  });

  it('lists what changed between two setups', () => {
    expect(setupDiff(BASE_SETUP, { ...BASE_SETUP, rearWing: 4 })).toEqual([{ field: 'rearWing', from: 6, to: 4 }]);
  });
});

describe('balance-aware speed profile', () => {
  it('is the same as the plain profile for a balanced car', () => {
    const balanced = { ...DEFAULT_CAR, aeroBalanceFront: (DEFAULT_CAR.wheelbaseM - DEFAULT_CAR.cgToFrontM) / DEFAULT_CAR.wheelbaseM };
    const plain = buildSpeedProfile(monza, balanced, 0.9);
    const aware = buildSpeedProfile(monza, { ...balanced, brakeBiasFront: 0.57 }, 0.9, { balanceAware: true });
    let maxDiff = 0;
    for (let i = 0; i < plain.length; i++) maxDiff = Math.max(maxDiff, Math.abs(plain[i]! - aware[i]!));
    expect(maxDiff).toBeLessThan(0.05);
  });

  it('is slower when the axles are out of balance', () => {
    const sum = (a: Float64Array) => a.reduce((x, y) => x + 1 / Math.max(y, 1), 0);
    const ok = buildSpeedProfile(monza, applySetup(BASE_SETUP), 0.9, { balanceAware: true });
    const bad = buildSpeedProfile(monza, applySetup({ ...BASE_SETUP, frontArb: 11, rearArb: 1 }), 0.9, { balanceAware: true });
    expect(sum(bad)).toBeGreaterThan(sum(ok));
  });
});

describe('testRun (headless test laps)', () => {
  it('is deterministic: same setup and seed give the same laps', () => {
    const a = testRun(monza, BASE_SETUP, { seed: 7, laps: 2 });
    const b = testRun(monza, BASE_SETUP, { seed: 7, laps: 2 });
    expect(a.lapTimes).toEqual(b.lapTimes);
    expect(a.lapTimes).toHaveLength(2);
  });

  it('different seeds give slightly different laps (driver noise)', () => {
    const a = testRun(monza, BASE_SETUP, { seed: 1, laps: 2 });
    const b = testRun(monza, BASE_SETUP, { seed: 2, laps: 2 });
    expect(a.lapTimes).not.toEqual(b.lapTimes);
    expect(Math.abs(a.lapTimes[0]! - b.lapTimes[0]!)).toBeLessThan(1);
  });

  it('reports flying laps in a plausible range plus balance and wear metrics', () => {
    const r = testRun(monza, BASE_SETUP, { seed: 3, laps: 2 });
    for (const t of r.lapTimes) {
      expect(t).toBeGreaterThan(80);
      expect(t).toBeLessThan(110);
    }
    expect(Number.isFinite(r.understeer)).toBe(true);
    expect(r.wearPerLap).toBeGreaterThan(0);
    expect(r.topSpeedKph).toBeGreaterThan(250);
  });
});
