import { describe, expect, it } from 'vitest';
import { computeFeatures } from '@/lib/tactical/features';
import type { TacticalEvent } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import { engineerFallback, route } from '../engineer/tools';
import { mockModel, NO_MODELS } from '../testing/mockModel';
import type { CrewStateType } from '../state';
import { drivingCoachNode } from './node';
import { coachingDue, drivingCoachInput } from './tools';

type Corner = NonNullable<TacticalView['coaching']>['corners'][number];
const corner = (over: Partial<Corner>): Corner => ({ corner: 'Turn 1', kind: 'slow', lossS: 0.1, brakeEarlyM: 0, minSpeedDeltaKph: 0, exitSpeedDeltaKph: 0, ...over });

function view(corners: Corner[], over: Partial<TacticalView> = {}): TacticalView {
  return {
    trackId: 'monza',
    trackName: 'Monza',
    lap: 5,
    totalLaps: 15,
    position: 4,
    carCount: 8,
    raceTimeS: 500,
    tyre: { compound: 'medium', wear: 0.3, laps: 4, wearPerLap: 0.075, cliff: 0.75 },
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
    field: [],
    coaching: { lap: 4, valid: true, corners },
    driver: ['brakes early in slow corners (about 20 m)'],
    ...over,
  };
}
const lapEvent: TacticalEvent = { type: 'lap', priority: 'info', key: 'lap-5', at: 500, detail: { lap: 5 } };
const state = (v: TacticalView): CrewStateType => ({ event: lapEvent, view: v, features: computeFeatures(v), consult: [], reports: {}, thoughts: [], radio: null });

const lateBraker = [corner({ corner: 'Turn 4', lossS: 0.6, brakeEarlyM: 25, minSpeedDeltaKph: -6 }), corner({ corner: 'Turn 1', lossS: 0.2, brakeEarlyM: 4, minSpeedDeltaKph: -9 })];

describe('Driving Coach tools', () => {
  it('coaches only a fresh, clean lap with time to find', () => {
    expect(coachingDue(view(lateBraker))).toBe(true);
    expect(coachingDue(view(lateBraker, { coaching: { lap: 3, valid: true, corners: lateBraker } }))).toBe(false);
    expect(coachingDue(view(lateBraker, { coaching: { lap: 4, valid: false, corners: lateBraker } }))).toBe(false);
    expect(coachingDue(view([corner({ lossS: 0.05 })]))).toBe(false);
  });

  it('puts the worst corner first and brings the habits along', () => {
    const input = drivingCoachInput(view([...lateBraker].reverse()));
    expect(input.corners[0]!.corner).toBe('Turn 4');
    expect(input.ruleTip?.fix).toBe('brake_later');
    expect(input.driver).toHaveLength(1);
  });

  it('the engineer routes clean laps to the coach and reads its tip out', () => {
    const v = view(lateBraker);
    expect(route(lapEvent, v, computeFeatures(v))).toContain('drivingCoach');
    const line = engineerFallback(lapEvent, v, computeFeatures(v), { drivingCoach: { tip: { corner: 'Turn 4', fix: 'brake_later', amount: 15, text: 'Brake 15 metres later into Turn 4.' }, summary: '' } });
    expect(line).toEqual({ text: 'Brake 15 metres later into Turn 4.', priority: 'info' });
  });
});

describe('Driving Coach node', () => {
  it('uses the model tip when it passes the guard rails', async () => {
    const m = mockModel({ drivingCoach: { tip: { corner: 'Turn 4', fix: 'brake_later', amount: 15, text: 'Brake 15 metres later into Turn 4, same old habit.' }, summary: 'Turn 4 braking costs 0.6 s.' } });
    const out = await drivingCoachNode(m)(state(view(lateBraker)), {});
    expect(out.reports?.drivingCoach?.tip?.amount).toBe(15);
    expect(out.thoughts?.[0]?.source).toBe('mock:test');
  });

  it('falls back to the rules on a made-up corner, a crazy amount, a timeout or no keys', async () => {
    const bad = [
      { tip: { corner: 'Turn 9', fix: 'brake_later', amount: 15, text: 'Brake 15 metres later into Turn 9.' }, summary: 'x' },
      { tip: { corner: 'Turn 4', fix: 'brake_later', amount: 55, text: 'Brake 55 metres later into Turn 4.' }, summary: 'x' },
      { delayMs: 5000, value: {} },
    ];
    for (const reply of bad) {
      const out = await drivingCoachNode(mockModel({ drivingCoach: reply }))(state(view(lateBraker)), {});
      expect(out.reports?.drivingCoach?.tip?.text).toBe('Brake 15 metres later into Turn 4.');
      expect(out.thoughts?.[0]?.source).toBe('rules');
    }
    const none = await drivingCoachNode(NO_MODELS)(state(view(lateBraker)), {});
    expect(none.reports?.drivingCoach?.tip?.fix).toBe('brake_later');
  });
});
