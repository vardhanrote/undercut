import { describe, expect, it } from 'vitest';
import { basicLine } from './basicEngineer';
import { computeFeatures } from './features';
import type { TacticalEvent, TacticalEventType } from './triggers';
import type { TacticalView } from './view';

const view: TacticalView = {
  trackId: 'monza',
  trackName: 'Monza',
  lap: 4,
  totalLaps: 10,
  position: 5,
  carCount: 8,
  raceTimeS: 400,
  tyre: { compound: 'medium', wear: 0.95, laps: 8, wearPerLap: 0.12, cliff: 0.75 },
  energy: { store: 0.08, mode: 'deploy' },
  ahead: { code: 'VAR', gapS: 0.84, closingSPerLap: 0.3, compound: 'soft', tyreLaps: 3 },
  behind: { code: 'OKO', gapS: 0.66, closingSPerLap: 0.2, compound: 'hard', tyreLaps: 3 },
  lastLapS: 98.2,
  bestLapS: 97.9,
  baseLapS: 97.5,
  pitLossS: 25,
  wearScale: 4,
  lapLengthM: 5762,
  stops: 0,
  inPit: false,
  boxRequested: null,
  trackLimitStrikes: 1,
  field: [],
};

const ev = (type: TacticalEventType, detail: TacticalEvent['detail'] = {}): TacticalEvent => ({ type, priority: 'normal', key: type, at: 0, detail });
const words = (s: string) => s.trim().split(/\s+/).length;

describe('basic engineer', () => {
  const f = computeFeatures(view);

  it('says box with the compound on a box call, urgently', () => {
    const line = basicLine(ev('boxNow', { compound: 'hard' }), view, f)!;
    expect(line.text).toMatch(/box/i);
    expect(line.text).toMatch(/hard/i);
    expect(line.priority).toBe('urgent');
  });

  it('puts numbers first and keeps every line to 15 words or fewer', () => {
    const types: [TacticalEventType, TacticalEvent['detail']][] = [
      ['lap', { lap: 4 }],
      ['finalLap', {}],
      ['cliffSoon', { lapsToCliff: 1.4 }],
      ['pitWindow', { plan: 'Box in 2 for hards' }],
      ['boxNow', { compound: 'hard' }],
      ['gapAhead', { code: 'VAR', gap: 0.84 }],
      ['gapBehind', { code: 'OKO', gap: 0.66 }],
      ['energyCritical', { store: 0.08 }],
      ['contact', { with: 'VAR' }],
      ['trackLimits', { strikes: 2, corner: 'Turn 1' }],
      ['rivalPitted', { code: 'VAR', compound: 'hard' }],
      ['pitOut', { compound: 'hard' }],
      ['finish', { position: 3 }],
      ['gainedPlace', { position: 4 }],
      ['lostPlace', { position: 6 }],
    ];
    for (const [type, detail] of types) {
      const line = basicLine(ev(type, detail), view, f);
      if (!line) continue;
      expect(words(line.text), `${type}: ${line.text}`).toBeLessThanOrEqual(15);
    }
    expect(basicLine(ev('gapAhead', { code: 'VAR', gap: 0.84 }), view, f)!.text).toMatch(/^VAR,? 0\.8/);
  });

  it('names the car and its gap on a threat from behind', () => {
    const line = basicLine(ev('gapBehind', { code: 'OKO', gap: 0.66 }), view, f)!;
    expect(line.text).toContain('OKO');
    expect(line.text).toContain('0.7');
  });

  it('escalates track limits on the third strike', () => {
    expect(basicLine({ ...ev('trackLimits', { strikes: 3, corner: 'Turn 4' }), priority: 'urgent' }, view, f)!.priority).toBe('urgent');
  });

  it('stays quiet when entering the pits', () => {
    expect(basicLine(ev('pitIn', { compound: 'hard' }), view, f)).toBeNull();
  });
});
