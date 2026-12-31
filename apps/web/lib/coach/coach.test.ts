import { describe, expect, it } from 'vitest';
import { TRACKS } from '@undercut/data';
import { AutoDriver, Race, Track, buildSpeedProfile } from '@undercut/sim';
import { coachTip, cornerDeltas, cornerZones, type CornerDelta, type LapTrace } from './corners';
import { LapRecorder } from './recorder';

const track = new Track(TRACKS.monza);
const profile = buildSpeedProfile(track);
const zones = cornerZones(track, profile);

/** Drive `laps` laps alone with an AI of the given skill and return the recorded traces. */
function drive(gripScale: number, laps = 2): LapTrace[] {
  const race = new Race(track, { seed: 3, carCount: 1, laps: laps + 1 });
  const ai = new AutoDriver(track, race.cars[0]!.params, { gripScale });
  const rec = new LapRecorder(track.n, track.step);
  const out: LapTrace[] = [];
  for (let i = 0; i < 120 * 140 * (laps + 1) && out.length < laps; i++) {
    race.step([ai.control(race.cars[0]!)]);
    const lap = rec.sample(race.cars[0]!, race.time);
    if (lap) out.push(lap);
  }
  return out;
}

describe('cornerZones', () => {
  it('finds the Monza braking zones in lap order, the chicanes as one zone each', () => {
    const names = zones.map((z) => z.name);
    expect(names[0]).toBe('Turn 1');
    expect(names).toContain('Turn 4');
    expect(names.length).toBeGreaterThanOrEqual(5);
    expect(names.length).toBeLessThanOrEqual(9);
    for (const z of zones) expect(z.refTimeS).toBeGreaterThan(0);
    const t1 = zones[0]!;
    expect(t1.kind).toBe('slow'); // the first chicane is under 120 km/h
    expect(t1.refMinKph).toBeLessThan(t1.refExitKph + 200);
  });
});

describe('cornerDeltas and coachTip', () => {
  const careful = drive(0.7);
  const fast = drive(0.9);

  it('records whole laps', () => {
    expect(careful.length).toBe(2);
    expect(careful[1]!.timeS).toBeGreaterThan(fast[1]!.timeS);
  });

  it('a careful driver brakes early and loses time in the slow corners', () => {
    const d = cornerDeltas(careful[1]!, zones, track.length);
    const t1 = d.find((x) => x.corner === 'Turn 1')!;
    expect(t1.lossS).toBeGreaterThan(0.2);
    expect(t1.brakeEarlyM).toBeGreaterThan(10);
    expect(t1.minSpeedDeltaKph).toBeLessThan(0);
    const tip = coachTip(d)!;
    expect(tip.fix).toBe('brake_later');
    expect(tip.text).toMatch(/^Brake \d+ metres later into Turn \d+/);
  });

  it('the reference driver is close to the limit lap everywhere', () => {
    const d = cornerDeltas(fast[1]!, zones, track.length);
    const total = d.reduce((s, x) => s + x.lossS, 0);
    const carefulTotal = cornerDeltas(careful[1]!, zones, track.length).reduce((s, x) => s + x.lossS, 0);
    expect(total).toBeLessThan(carefulTotal / 2);
  });

  it('says nothing when every corner is within a tenth', () => {
    const d: CornerDelta[] = [{ corner: 'Turn 1', kind: 'slow', lossS: 0.05, brakeEarlyM: 20, minSpeedDeltaKph: -2, exitSpeedDeltaKph: 0 }];
    expect(coachTip(d)).toBeNull();
  });

  it('asks to brake earlier when the driver runs deep and kills the apex speed', () => {
    const d: CornerDelta[] = [{ corner: 'Turn 4', kind: 'medium', lossS: 0.4, brakeEarlyM: -25, minSpeedDeltaKph: -15, exitSpeedDeltaKph: -12 }];
    expect(coachTip(d)!.fix).toBe('brake_earlier');
  });

  it('asks for apex speed when the brake point is right but the corner is slow', () => {
    const d: CornerDelta[] = [{ corner: 'Turn 8', kind: 'fast', lossS: 0.3, brakeEarlyM: 2, minSpeedDeltaKph: -20, exitSpeedDeltaKph: -10 }];
    const tip = coachTip(d)!;
    expect(tip.fix).toBe('carry_speed');
    expect(tip.amount).toBe(10);
  });
});

import { emptyProfile, tendencies, updateProfile } from './profile';

describe('driver profile', () => {
  const lap = (brake: number | null, apex: number, loss: number): CornerDelta[] => [
    { corner: 'Turn 1', kind: 'slow', lossS: loss, brakeEarlyM: brake, minSpeedDeltaKph: apex, exitSpeedDeltaKph: 0 },
    { corner: 'Turn 11', kind: 'medium', lossS: 0.05, brakeEarlyM: 0, minSpeedDeltaKph: -1, exitSpeedDeltaKph: 0 },
  ];

  it('says nothing until it has seen a few laps', () => {
    const p = updateProfile(updateProfile(emptyProfile(), 'monza', lap(20, -2, 0.5)), 'monza', lap(20, -2, 0.5));
    expect(tendencies(p, 'monza')).toEqual([]);
  });

  it('spots a habit across laps and the weakest corner of this track', () => {
    let p = emptyProfile();
    for (const b of [18, 22, 20, null]) p = updateProfile(p, 'monza', lap(b, -3, 0.6));
    const t = tendencies(p, 'monza');
    expect(t[0]).toBe('Weakest corner here: Turn 1 (0.6 s a lap)');
    expect(t).toContain('Brakes early in slow corners (about 20 m)');
    expect(tendencies(p, 'bahrain').some((x) => x.startsWith('Weakest'))).toBe(false);
  });
});

import { debriefFallback, summarise } from './debrief';

describe('debrief summary', () => {
  const lapOf = (lap: number, timeS: number, valid: boolean, t4: number): { lap: number; timeS: number; valid: boolean; corners: CornerDelta[] } => ({
    lap,
    timeS,
    valid,
    corners: [
      { corner: 'Turn 1', kind: 'slow', lossS: 0.1, brakeEarlyM: 5, minSpeedDeltaKph: -2, exitSpeedDeltaKph: -1 },
      { corner: 'Turn 4', kind: 'slow', lossS: t4, brakeEarlyM: 30, minSpeedDeltaKph: -4, exitSpeedDeltaKph: -3 },
    ],
  });

  it('averages clean laps only and finds the corner with the time', () => {
    const s = summarise([lapOf(1, 101, true, 0.6), lapOf(2, 100, true, 0.4), lapOf(3, 99, false, 2)], { track: 'Monza', position: 3, carCount: 8, driver: [] });
    expect(s.cleanLaps).toBe(2);
    expect(s.bestLapS).toBe(100);
    const t4 = s.corners.find((c) => c.corner === 'Turn 4')!;
    expect(t4.avgLossS).toBe(0.5);
    expect(t4.bestLapLossS).toBe(0.4);
    expect(t4.tip?.fix).toBe('brake_later');
    const report = debriefFallback(s);
    expect(report.headline).toBe('Turn 4 is where the lap time is');
    expect(report.focus[0]).toBe('Turn 4');
  });

  it('explains an empty report when no lap was clean', () => {
    const s = summarise([lapOf(1, 101, false, 0.6)], { track: 'Monza', position: 5, carCount: 8, driver: [] });
    expect(debriefFallback(s).headline).toMatch(/No clean laps/);
  });
});
