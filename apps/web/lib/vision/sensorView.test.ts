import { describe, expect, it } from 'vitest';
import type { TacticalEvent } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import { assignCodes, offTrackFromSeg, type PerceptionSnapshot, type SensorCar } from './perception';
import { SensorScore } from './score';
import { sensorIncidents, sensorView } from './sensorView';

function oracle(over: Partial<TacticalView> = {}): TacticalView {
  return {
    trackId: 'monza',
    trackName: 'Monza',
    lap: 3,
    totalLaps: 10,
    position: 4,
    carCount: 8,
    raceTimeS: 300,
    tyre: { compound: 'medium', wear: 0.24, laps: 2, wearPerLap: 0.12, cliff: 0.75 },
    energy: { store: 0.6, mode: 'balanced' },
    ahead: { code: 'VAR', gapS: 0.8, closingSPerLap: 0.2, compound: 'medium', tyreLaps: 2 },
    behind: { code: 'OKO', gapS: 2.5, closingSPerLap: 0, compound: 'hard', tyreLaps: 2 },
    lastLapS: 98.1,
    bestLapS: 97.9,
    baseLapS: 97.5,
    pitLossS: 25,
    wearScale: 4,
    lapLengthM: 5762,
    stops: 0,
    inPit: false,
    boxRequested: null,
    trackLimitStrikes: 2,
    field: [
      { code: 'VAR', position: 3, compound: 'soft', tyreLaps: 5, stops: 0, inPit: false, gapToPlayerS: -0.8 },
      { code: 'YOU', position: 4, compound: 'medium', tyreLaps: 2, stops: 0, inPit: false, gapToPlayerS: 0 },
      { code: 'OKO', position: 5, compound: 'hard', tyreLaps: 2, stops: 0, inPit: false, gapToPlayerS: 2.5 },
    ],
    ...over,
  };
}

const car = (over: Partial<SensorCar> = {}): SensorCar => ({
  trackId: 1,
  view: 'front',
  box: { x0: 150, x1: 170, y0: 70, y1: 80, score: 0.9 },
  code: 'VAR',
  distanceM: 60,
  closingMps: 1,
  gapS: 0.75,
  closingSPerLap: 0.3,
  ...over,
});

const snap = (over: Partial<PerceptionSnapshot> = {}): PerceptionSnapshot => ({
  status: 'ready',
  error: null,
  threads: 2,
  hz: 6,
  detMs: 140,
  segMs: 210,
  cars: [],
  ahead: null,
  behind: null,
  offTrack: false,
  excursions: 1,
  image: null,
  seg: null,
  ...over,
});

describe('sensorView', () => {
  it('takes the car ahead from the cameras, with its tyres from the timing screen', () => {
    const v = sensorView(oracle(), snap({ ahead: car() }), 1.4);
    expect(v.ahead).toEqual({ code: 'VAR', gapS: 0.75, closingSPerLap: 0.3, compound: 'soft', tyreLaps: 5, source: 'camera' });
    expect(v.trackLimitStrikes).toBe(1); // track-seg's count, not race control's
  });

  it('does not know about a car inside camera range that the cameras missed', () => {
    expect(sensorView(oracle(), snap(), 1.4).ahead).toBeNull();
  });

  it('falls back to the timing screen beyond camera range', () => {
    expect(sensorView(oracle(), snap(), 1.4).behind).toMatchObject({ code: 'OKO', gapS: 2.5, source: 'timing' });
  });

  it('names an unidentified car after the next car on the timing screen', () => {
    const v = sensorView(oracle({ ahead: null }), snap({ ahead: car({ code: null }) }), 1.4);
    expect(v.ahead?.code).toBe('VAR');
  });
});

describe('sensorIncidents', () => {
  it("swaps race control's track-limit notes for what the cameras saw", () => {
    const out = sensorIncidents([{ type: 'trackLimits', strikes: 3, corner: 'Turn 1' }, { type: 'contact', with: 'VAR' }], 1, 2, 'Turn 4');
    expect(out).toEqual([{ type: 'contact', with: 'VAR' }, { type: 'trackLimits', strikes: 2, corner: 'Turn 4' }]);
  });
});

describe('offTrackFromSeg', () => {
  const map = (k: number) => {
    const m = new Uint8Array(80 * 80).fill(1);
    for (let y = 30; y < 40; y++) for (let x = 25; x < 55; x++) m[y * 80 + x] = k;
    return m;
  };
  it('flags grass or run-off just ahead of the nose, not kerbs', () => {
    expect(offTrackFromSeg(map(4))).toBe(true);
    expect(offTrackFromSeg(map(3))).toBe(true);
    expect(offTrackFromSeg(map(2))).toBe(false);
    expect(offTrackFromSeg(map(1))).toBe(false);
  });
});

describe('SensorScore', () => {
  const ev = (type: TacticalEvent['type']): TacticalEvent => ({ type, priority: 'normal', key: type, at: 0, detail: {} });

  it('measures gap error and sightings when the cameras name the right car', () => {
    const s = new SensorScore();
    const o = oracle();
    s.update(o, sensorView(o, snap({ ahead: car() }), 1.4), [], [], 0);
    s.update(o, sensorView(o, snap(), 1.4), [], [], 0.5);
    const r = s.summary();
    expect(r.gapErrorS).toBeCloseTo(0.05);
    expect(r.seenRate).toBe(0.5);
    expect(r.idRate).toBe(1);
  });

  it('counts events both modes fired within 3 s as agreement, lone ones as not', () => {
    const s = new SensorScore();
    const o = oracle();
    s.update(o, o, [ev('gapAhead')], [], 10);
    s.update(o, o, [], [ev('gapAhead')], 11.5); // same decision, 1.5 s later
    s.update(o, o, [ev('gapBehind')], [], 12);
    s.update(o, o, [], [], 16); // the gapBehind expired unmatched
    expect(s.summary()).toMatchObject({ eventAgreement: 0.5, events: 2 });
  });
});

describe('assignCodes', () => {
  it('gives each driver code to at most one car, strongest claim first', () => {
    const cars = [{ code: null as string | null, id: 1 }, { code: null as string | null, id: 2 }, { code: null as string | null, id: 3 }];
    const votes = new Map([
      [1, new Map([['BRA', 3]])],
      [2, new Map([['BRA', 1.2]])], // weaker claim on the same car: stays unnamed
      [3, new Map([['VAR', 0.4]])], // too few votes
    ]);
    assignCodes(cars, (c) => votes.get(c.id));
    expect(cars.map((c) => c.code)).toEqual(['BRA', null, null]);
  });
});
