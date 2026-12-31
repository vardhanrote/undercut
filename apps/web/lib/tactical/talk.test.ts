import { describe, expect, it } from 'vitest';
import { answer } from './basicEngineer';
import { computeFeatures } from './features';
import { TriggerEngine } from './triggers';
import type { TacticalView } from './view';

const view: TacticalView = {
  trackId: 'monza',
  trackName: 'Monza',
  lap: 5,
  totalLaps: 15,
  position: 4,
  carCount: 8,
  raceTimeS: 500,
  tyre: { compound: 'medium', wear: 0.3, laps: 4, wearPerLap: 0.075, cliff: 0.75 },
  energy: { store: 0.6, mode: 'balanced' },
  ahead: { code: 'OKO', gapS: 1.24, closingSPerLap: 0.1, compound: 'medium', tyreLaps: 4 },
  behind: null,
  lastLapS: 99.2,
  bestLapS: 98.5,
  baseLapS: 98.4,
  pitLossS: 25,
  wearScale: 4,
  lapLengthM: 5762,
  stops: 0,
  inPit: false,
  boxRequested: null,
  trackLimitStrikes: 0,
  field: [],
};

describe('talk to the crew', () => {
  const f = computeFeatures(view);
  it('answers every question with facts, in at most 15 words', () => {
    expect(answer('gap', view, f).text).toBe('P4. 1.2 to OKO ahead, clear behind.');
    expect(answer('tyres', view, f).text).toMatch(/^Mediums, 4 laps old\. About \d+ laps before they drop off\.$/);
    expect(answer('box', view, f).text).toMatch(/^(Not yet|Negative|Yes)/);
    expect(answer('pace', view, f).text).toBe('Good lap, 99.2. Keep doing that.');
    for (const q of ['gap', 'tyres', 'box', 'pace']) expect(answer(q, view, f).text.split(' ').length).toBeLessThanOrEqual(15);
  });

  it('a question becomes a normal-priority event with its own key', () => {
    const t = new TriggerEngine();
    t.update(view, [], 10);
    const [e] = t.update(view, [{ type: 'driverQuery', q: 'box' }], 11);
    expect(e).toMatchObject({ type: 'driverQuery', priority: 'normal', detail: { q: 'box' } });
    const [again] = t.update(view, [{ type: 'driverQuery', q: 'box' }], 15);
    expect(again!.key).not.toBe(e!.key);
  });
});
