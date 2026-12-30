import { describe, expect, it } from 'vitest';
import { computeFeatures } from './features';
import { RadioGate, type RadioMessage } from './radioGate';
import { TriggerEngine } from './triggers';
import { TacticalViewSchema, type TacticalView } from './view';

function view(over: Partial<TacticalView> = {}): TacticalView {
  return {
    trackId: 'monza',
    trackName: 'Monza',
    lap: 3,
    totalLaps: 10,
    position: 6,
    carCount: 8,
    raceTimeS: 300,
    tyre: { compound: 'medium', wear: 0.24, laps: 2, wearPerLap: 0.12, cliff: 0.75 },
    energy: { store: 0.6, mode: 'balanced' },
    ahead: { code: 'VAR', gapS: 1.8, closingSPerLap: 0.2, compound: 'medium', tyreLaps: 2 },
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
    trackLimitStrikes: 0,
    field: [],
    ...over,
  };
}

describe('tactical view', () => {
  it('the schema accepts a valid view and rejects a broken one', () => {
    expect(TacticalViewSchema.safeParse(view()).success).toBe(true);
    expect(TacticalViewSchema.safeParse({ ...view(), lap: 'three' }).success).toBe(false);
  });
});

describe('features', () => {
  it('forecasts laps to the tyre cliff from the observed wear rate', () => {
    const f = computeFeatures(view());
    expect(f.lapsToCliff).toBeCloseTo((0.75 - 0.24) / 0.12, 5);
    expect(f.cliffSoon).toBe(false);
    expect(computeFeatures(view({ tyre: { compound: 'medium', wear: 0.6, laps: 5, wearPerLap: 0.12, cliff: 0.75 } })).cliffSoon).toBe(true);
  });

  it('opens the pit window when the best plan stops within two laps, and calls box on a dead tyre', () => {
    const early = computeFeatures(view());
    expect(early.pitWindowOpen).toBe(false);
    const worn = computeFeatures(view({ tyre: { compound: 'medium', wear: 0.95, laps: 8, wearPerLap: 0.12, cliff: 0.75 } }));
    expect(worn.pitWindowOpen).toBe(true);
    expect(worn.boxThisLap).toBe(true);
    expect(worn.strategy[0]!.stops[0]!.afterLap).toBe(1);
  });

  it('never opens the pit window on the last lap', () => {
    const f = computeFeatures(view({ lap: 10, tyre: { compound: 'medium', wear: 1, laps: 9, wearPerLap: 0.12, cliff: 0.75 } }));
    expect(f.lastLap).toBe(true);
    expect(f.pitWindowOpen).toBe(false);
  });

  it('flags DRS range, a threat behind and a low battery', () => {
    const f = computeFeatures(
      view({
        ahead: { code: 'VAR', gapS: 0.7, closingSPerLap: 0.3, compound: 'medium', tyreLaps: 2 },
        behind: { code: 'OKO', gapS: 0.6, closingSPerLap: 0.4, compound: 'soft', tyreLaps: 1 },
        energy: { store: 0.08, mode: 'deploy' },
      }),
    );
    expect(f.drsRange).toBe(true);
    expect(f.underThreat).toBe(true);
    expect(f.energyCritical).toBe(true);
  });
});

describe('trigger engine', () => {
  it('fires a lap event once per completed lap', () => {
    const t = new TriggerEngine();
    expect(t.update(view({ lap: 3 }), [], 0).filter((e) => e.type === 'lap')).toHaveLength(0); // first look: no change yet
    expect(t.update(view({ lap: 4 }), [], 1).filter((e) => e.type === 'lap')).toHaveLength(1);
    expect(t.update(view({ lap: 4 }), [], 2).filter((e) => e.type === 'lap')).toHaveLength(0);
  });

  it('fires the cliff warning once per stint, and again after a stop', () => {
    const t = new TriggerEngine();
    const worn = view({ tyre: { compound: 'medium', wear: 0.6, laps: 5, wearPerLap: 0.12, cliff: 0.75 } });
    expect(t.update(worn, [], 0).some((e) => e.type === 'cliffSoon')).toBe(true);
    expect(t.update(worn, [], 1).some((e) => e.type === 'cliffSoon')).toBe(false);
    t.update(view({ stops: 1, tyre: { compound: 'hard', wear: 0, laps: 0, wearPerLap: 0.075, cliff: 0.8 } }), [], 2);
    const wornAgain = view({ stops: 1, tyre: { compound: 'hard', wear: 0.7, laps: 9, wearPerLap: 0.075, cliff: 0.8 } });
    expect(t.update(wornAgain, [], 3).some((e) => e.type === 'cliffSoon')).toBe(true);
  });

  it('fires when the gap ahead drops into DRS range, not while it stays there', () => {
    const t = new TriggerEngine();
    t.update(view(), [], 0);
    const close = view({ ahead: { code: 'VAR', gapS: 0.8, closingSPerLap: 0.3, compound: 'medium', tyreLaps: 2 } });
    expect(t.update(close, [], 1).some((e) => e.type === 'gapAhead')).toBe(true);
    expect(t.update(close, [], 2).some((e) => e.type === 'gapAhead')).toBe(false);
  });

  it('passes incidents through: contact is urgent, a rival pitting is normal', () => {
    const t = new TriggerEngine();
    const out = t.update(view(), [{ type: 'contact', with: 'VAR' }, { type: 'rivalPitted', code: 'OKO', compound: 'hard' }], 0);
    expect(out.find((e) => e.type === 'contact')?.priority).toBe('urgent');
    expect(out.find((e) => e.type === 'rivalPitted')?.priority).toBe('normal');
  });
});

describe('radio gate', () => {
  const msg = (id: string, priority: RadioMessage['priority'], key = id, createdAt = 0): RadioMessage => ({ id, text: id, priority, key, createdAt });

  it('speaks urgent messages before normal ones before info', () => {
    const g = new RadioGate();
    g.offer(msg('info', 'info'), 1);
    g.offer(msg('normal', 'normal'), 1);
    g.offer(msg('urgent', 'urgent'), 1);
    expect(g.next(0, 1)?.id).toBe('urgent');
    expect(g.next(0, 1)?.id).toBe('normal');
  });

  it('drops a message with the same key as one said recently', () => {
    const g = new RadioGate();
    expect(g.offer(msg('a', 'normal', 'box'), 1)).toBe(true);
    g.next(0, 1);
    expect(g.offer(msg('b', 'normal', 'box', 10), 1)).toBe(false);
    expect(g.offer(msg('c', 'normal', 'box', 120), 1)).toBe(true);
  });

  it('allows two non-urgent messages per lap; urgent ones always get through', () => {
    const g = new RadioGate();
    for (const id of ['a', 'b', 'c']) g.offer(msg(id, 'normal'), 2);
    expect(g.next(0, 2)?.id).toBe('a');
    expect(g.next(0, 2)?.id).toBe('b');
    expect(g.next(0, 2)).toBeNull();
    g.offer(msg('u', 'urgent'), 2);
    expect(g.next(0, 2)?.id).toBe('u');
    expect(g.next(0, 3)?.id).toBe('c'); // next lap: budget refreshed
  });

  it('throws away stale messages instead of reading them late', () => {
    const g = new RadioGate();
    g.offer(msg('old', 'info', 'old', 0), 1);
    expect(g.next(30, 1)).toBeNull();
  });
});
