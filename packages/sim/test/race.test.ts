import { describe, expect, it } from 'vitest';
import { TRACKS, TRACK_IDS } from '@undercut/data';
import { AutoDriver, Race, SIM_DT, Track, type SimEvent } from '../src';

const tracks = Object.fromEntries(TRACK_IDS.map((id) => [id, new Track(TRACKS[id])])) as Record<string, Track>;

function runRace(trackId: string, seconds: number, carCount = 1, seed = 7) {
  const track = tracks[trackId]!;
  const race = new Race(track, { seed, carCount });
  const drivers = race.cars.map((_, i) => new AutoDriver(track, undefined, { gripScale: 0.9 - i * 0.01 }));
  const events: SimEvent[] = [];
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) {
    race.step(race.cars.map((c) => drivers[c.id]!.control(c)));
    events.push(...race.events);
  }
  return { race, events };
}

describe('track model', () => {
  it.each(TRACK_IDS)('%s: projects centreline points onto themselves', (id) => {
    const t = tracks[id]!;
    for (const i of [0, 137, Math.floor(t.n / 2), t.n - 1]) {
      const p = t.project(t.x[i]!, t.y[i]!);
      expect(Math.abs(p.d)).toBeLessThan(0.05);
      expect(Math.abs(p.s - i * t.step)).toBeLessThan(0.5);
    }
  });

  it.each(TRACK_IDS)('%s: curvature integrates to one full turn', (id) => {
    const t = tracks[id]!;
    let total = 0;
    for (let i = 0; i < t.n; i++) total += t.curvature[i]! * t.step;
    expect(Math.abs(Math.abs(total) - 2 * Math.PI)).toBeLessThan(0.05);
  });

  it('measures lateral offset with the right sign', () => {
    const t = tracks.monza!;
    const left = t.pointAt(1000, 3);
    expect(t.project(left.x, left.y).d).toBeCloseTo(3, 1);
  });
});

describe('race simulation', () => {
  it('is deterministic: same seed and inputs give the same hash', () => {
    const a = runRace('monza', 30, 4);
    const b = runRace('monza', 30, 4);
    expect(a.race.hash()).toBe(b.race.hash());
  });

  it.each(TRACK_IDS)('%s: the AI driver completes a timed lap in a realistic time', (id) => {
    const { events } = runRace(id, 230);
    const laps = events.filter((e) => e.type === 'lap');
    expect(laps.length).toBeGreaterThanOrEqual(1);
    const lap = laps[laps.length - 1]!;
    if (lap.type !== 'lap') throw new Error('unreachable');
    // Real pole laps: Monza 78.8 s, Bahrain 89.8 s. The AI drives the centreline at 90% grip.
    const ref = TRACKS[id as keyof typeof TRACKS].reference.lapTimeS;
    expect(lap.time).toBeGreaterThan(ref * 0.95);
    expect(lap.time).toBeLessThan(ref * 1.3);
    expect(events.some((e) => e.type === 'recovered')).toBe(false);
  });

  it.each(TRACK_IDS)('%s: the AI driver stays on track for two laps', (id) => {
    const track = tracks[id]!;
    const race = new Race(track, { seed: 3, carCount: 1 });
    const driver = new AutoDriver(track);
    let worst = 0;
    for (let i = 0; i < Math.round(200 / SIM_DT); i++) {
      race.step([driver.control(race.cars[0]!)]);
      worst = Math.max(worst, Math.abs(race.cars[0]!.pos.d));
    }
    expect(worst).toBeLessThan(track.halfWidth + 1);
  });

  it('reports three sectors that add up to the lap time', () => {
    const { events } = runRace('bahrain', 200);
    const lap = events.find((e) => e.type === 'lap');
    if (!lap || lap.type !== 'lap') throw new Error('no lap completed');
    const sectors = events.filter((e) => e.type === 'sector' && e.lap === lap.lap);
    expect(sectors).toHaveLength(3);
    const sum = sectors.reduce((acc, e) => acc + (e.type === 'sector' ? e.time : 0), 0);
    expect(sum).toBeCloseTo(lap.time, 6);
  });

  it('flags track limits when a car runs wide', () => {
    const track = tracks.monza!;
    const race = new Race(track, { seed: 1, carCount: 1 });
    const driver = new AutoDriver(track);
    const events: SimEvent[] = [];
    // Drive normally to start a timed lap, then steer hard left on a straight.
    for (let i = 0; i < 120 * 12; i++) {
      race.step([driver.control(race.cars[0]!)]);
      events.push(...race.events);
    }
    for (let i = 0; i < 120 * 3; i++) {
      const c = driver.control(race.cars[0]!);
      race.step([{ ...c, steer: 1 }]);
      events.push(...race.events);
    }
    expect(events.some((e) => e.type === 'trackLimits')).toBe(true);
    expect(race.cars[0]!.timing.currentLapValid).toBe(false);
  });
});
