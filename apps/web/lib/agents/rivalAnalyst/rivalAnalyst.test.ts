import { describe, expect, it } from 'vitest';
import { computeFeatures } from '@/lib/tactical/features';
import type { TacticalEvent } from '@/lib/tactical/triggers';
import type { FieldCar, TacticalView } from '@/lib/tactical/view';
import { engineerFallback } from '../engineer/tools';
import { mockModel, NO_MODELS } from '../testing/mockModel';
import type { CrewStateType } from '../state';
import { rivalAnalystNode } from './node';
import { predictRivalPit, rivalAnalystFallback, rivalAnalystInput } from './tools';

/** Lap 6 of 15 at Monza, our mediums wearing 0.075 a lap; rivals set per test. */
function view(field: FieldCar[], over: Partial<TacticalView> = {}): TacticalView {
  return {
    trackId: 'monza',
    trackName: 'Monza',
    lap: 6,
    totalLaps: 15,
    position: 4,
    carCount: 8,
    raceTimeS: 600,
    tyre: { compound: 'medium', wear: 0.375, laps: 5, wearPerLap: 0.075, cliff: 0.75 },
    energy: { store: 0.6, mode: 'balanced' },
    ahead: null,
    behind: null,
    lastLapS: 99,
    bestLapS: 98.5,
    baseLapS: 98.4,
    pitLossS: 25,
    wearScale: 4,
    lapLengthM: 5762,
    stops: 0,
    inPit: false,
    boxRequested: null,
    trackLimitStrikes: 0,
    field: [{ code: 'YOU', position: 4, compound: 'medium', tyreLaps: 5, stops: 0, inPit: false, gapToPlayerS: 0 }, ...field],
    ...over,
  };
}
const car = (over: Partial<FieldCar>): FieldCar => ({ code: 'AAA', position: 5, compound: 'medium', tyreLaps: 5, stops: 0, inPit: false, gapToPlayerS: 2, ...over });
const ev = (type: TacticalEvent['type']): TacticalEvent => ({ type, priority: 'normal', key: type, at: 600, detail: {} });
const state = (v: TacticalView, e: TacticalEvent): CrewStateType => ({ event: e, view: v, features: computeFeatures(v), consult: [], reports: {}, thoughts: [], radio: null });

describe('predict_rival_pit', () => {
  it('expects a car on old softs to box very soon, and one on fresh hards much later or not at all', () => {
    const v = view([]);
    const worn = predictRivalPit(car({ compound: 'soft', tyreLaps: 7 }), v);
    const fresh = predictRivalPit(car({ compound: 'hard', tyreLaps: 1, stops: 1 }), v);
    expect(worn.pitInLaps).not.toBeNull();
    expect(worn.pitInLaps!).toBeLessThanOrEqual(2);
    expect(fresh.pitInLaps === null || fresh.pitInLaps > 5).toBe(true);
  });

  it('predicts no stop on the last lap', () => {
    expect(predictRivalPit(car({ compound: 'soft', tyreLaps: 12 }), view([], { lap: 15 })).pitInLaps).toBeNull();
  });

  it('confidence stays between 0.5 and 0.95', () => {
    for (const c of [car({ compound: 'soft', tyreLaps: 1 }), car({ compound: 'hard', tyreLaps: 9 })]) {
      const p = predictRivalPit(c, view([]));
      expect(p.confidence).toBeGreaterThanOrEqual(0.5);
      expect(p.confidence).toBeLessThanOrEqual(0.95);
    }
  });
});

describe('rival analyst input and fallback', () => {
  it('looks only at nearby running cars, nearest first', () => {
    const v = view([car({ code: 'NEA', gapToPlayerS: 1.2 }), car({ code: 'FAR', gapToPlayerS: 15 }), car({ code: 'PIT', gapToPlayerS: -2, inPit: true }), car({ code: 'MID', gapToPlayerS: -3 })]);
    expect(rivalAnalystInput(v, 'lap').rivals.map((r) => r.code)).toEqual(['NEA', 'MID']);
  });

  it('flags an undercut threat from a close car behind about to box', () => {
    const v = view([car({ code: 'BEH', compound: 'soft', tyreLaps: 7, gapToPlayerS: 1.5 })]);
    const out = rivalAnalystFallback(rivalAnalystInput(v, 'gapBehind'));
    expect(out.watch).toEqual({ code: 'BEH', kind: 'undercut_threat' });
    expect(out.summary).toContain('BEH');
  });

  it('flags an overcut chance from a close car ahead about to box', () => {
    const v = view([car({ code: 'AHD', compound: 'soft', tyreLaps: 7, gapToPlayerS: -1.5 })]);
    expect(rivalAnalystFallback(rivalAnalystInput(v, 'gapAhead')).watch).toEqual({ code: 'AHD', kind: 'overcut_chance' });
  });

  it('the engineer turns an undercut threat into a radio line', () => {
    const v = view([car({ code: 'BEH', compound: 'soft', tyreLaps: 7, gapToPlayerS: 1.5 })]);
    const rivalAnalyst = rivalAnalystFallback(rivalAnalystInput(v, 'gapBehind'));
    const line = engineerFallback(ev('gapBehind'), v, computeFeatures(v), { rivalAnalyst });
    expect(line?.text).toMatch(/BEH.*undercut/);
  });
});

describe('rival analyst node', () => {
  const v = view([car({ code: 'BEH', compound: 'soft', tyreLaps: 7, gapToPlayerS: 1.5 }), car({ code: 'AHD', gapToPlayerS: -5 })]);
  const good = {
    predictions: [
      { code: 'BEH', pitInLaps: 1, compound: 'hard', confidence: 0.8 },
      { code: 'GHO', pitInLaps: 1, compound: 'hard', confidence: 0.9 }, // not on the timing screen
    ],
    watch: null, // wrong: recomputed by the guard rail
    summary: 'BEH boxes this lap for hards.',
  };

  it('uses the model, drops invented rivals and recomputes the watch flag', async () => {
    const out = await rivalAnalystNode(mockModel({ rivalAnalyst: good }))(state(v, ev('gapBehind')));
    const r = out.reports!.rivalAnalyst!;
    expect(r.predictions.map((p) => p.code)).toEqual(['BEH']);
    expect(r.watch).toEqual({ code: 'BEH', kind: 'undercut_threat' });
    expect(out.thoughts?.[0]).toMatchObject({ agent: 'rivalAnalyst', source: 'mock:test' });
  });

  it('falls back to the strategy model on a timeout', async () => {
    const out = await rivalAnalystNode(mockModel({ rivalAnalyst: { delayMs: 99_999, value: good } }))(state(v, ev('gapBehind')));
    expect(out.thoughts?.[0]?.source).toBe('rules');
    expect(out.reports!.rivalAnalyst!.predictions).toHaveLength(2);
  });

  it('falls back on malformed output', async () => {
    const out = await rivalAnalystNode(mockModel({ rivalAnalyst: { predictions: 'soon' } }))(state(v, ev('pitWindow')));
    expect(out.thoughts?.[0]?.source).toBe('rules');
  });

  it('runs without model keys', async () => {
    const out = await rivalAnalystNode(NO_MODELS)(state(v, ev('lap')));
    expect(out.reports!.rivalAnalyst!.predictions.length).toBeGreaterThan(0);
  });
});
