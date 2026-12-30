import { describe, expect, it } from 'vitest';
import { TRACKS, TRACK_IDS } from '@undercut/data';
import { AutoDriver, PIT_SPEED_MS, Race, SIM_DT, Track, pitLane, type Compound, type SimEvent } from '../src';

const tracks = Object.fromEntries(TRACK_IDS.map((id) => [id, new Track(TRACKS[id])])) as Record<string, Track>;

/** One car on the AutoDriver; `box` is held from `boxFrom` seconds until the car has pitted. */
function run(trackId: string, seconds: number, box?: { compound: Compound; from?: number }) {
  const track = tracks[trackId]!;
  const race = new Race(track, { seed: 3, carCount: 1 });
  const driver = new AutoDriver(track, undefined, { gripScale: 0.9 });
  const events: SimEvent[] = [];
  let pitted = false;
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    const car = race.cars[0]!;
    const c = driver.control(car);
    if (box && !pitted && race.time >= (box.from ?? 0)) c.box = box.compound;
    race.step([c]);
    for (const e of race.events) if (e.type === 'pitIn') pitted = true;
    events.push(...race.events);
  }
  return { race, events };
}

function lapEndTimes(events: SimEvent[]): number[] {
  // Race time when each lap was completed: the lap's start plus its length.
  let t = 0;
  const out: number[] = [];
  for (const e of events) if (e.type === 'lap') out.push((t += e.time));
  return out;
}

describe('pit lane geometry', () => {
  it.each(TRACK_IDS)('%s: spans the finish line on one side, long enough for the real pit loss', (id) => {
    const t = tracks[id]!;
    const lane = pitLane(t);
    expect(lane.entry).toBeGreaterThan(t.length / 2); // before the line
    expect(lane.exit).toBeLessThan(t.length / 2); // after it
    expect(lane.length).toBeGreaterThan(300);
    expect(lane.length).toBeLessThan(1000);
    expect(Math.abs(lane.side)).toBe(1);
    expect(lane.offset).toBeGreaterThan(t.halfWidth);
    expect(lane.lossS).toBeCloseTo(Number(TRACKS[id as keyof typeof TRACKS].pitLossS!.normal), 0);
  });
});

describe('pit stops', () => {
  it('a car asked to box goes through the lane and leaves on new tyres', () => {
    const { race, events } = run('monza', 200, { compound: 'soft' });
    const car = race.cars[0]!;
    const pitIn = events.find((e) => e.type === 'pitIn');
    const pitOut = events.find((e) => e.type === 'pitOut');
    expect(pitIn).toBeDefined();
    expect(pitOut).toBeDefined();
    expect(car.pit).toBeNull();
    expect(car.stops).toBe(1);
    expect(car.tyres.compound).toBe('soft');
    expect(car.tyres.distance).toBeLessThan(tracks.monza!.length);
  });

  it('never pits on the run from the grid: the first stop comes at the end of lap 1 or later', () => {
    const { events } = run('monza', 200, { compound: 'hard' });
    const pitIn = events.find((e) => e.type === 'pitIn');
    if (pitIn?.type !== 'pitIn') throw new Error('no pit stop');
    expect(pitIn.lap).toBeGreaterThanOrEqual(1);
  });

  it.each(TRACK_IDS)('%s: a stop costs about the real pit loss', (id) => {
    const lane = pitLane(tracks[id]!);
    const base = lapEndTimes(run(id, 380).events);
    const pit = lapEndTimes(run(id, 420, { compound: 'medium', from: 1 }).events);
    const loss = pit[2]! - base[2]!; // three laps done, one of them through the pits
    expect(loss).toBeGreaterThan(lane.lossS - 4);
    expect(loss).toBeLessThan(lane.lossS + 4);
  });

  it('takes no track-limit strikes in the pit lane', () => {
    const { events } = run('bahrain', 230, { compound: 'medium' });
    expect(events.some((e) => e.type === 'pitIn')).toBe(true);
    expect(events.filter((e) => e.type === 'trackLimits')).toHaveLength(0);
  });

  it('obeys the pit speed limit while in the lane', () => {
    const track = tracks.monza!;
    const race = new Race(track, { seed: 3, carCount: 1 });
    const driver = new AutoDriver(track, undefined, { gripScale: 0.9 });
    let maxInLane = 0;
    for (let i = 0; i < Math.round(200 / SIM_DT); i++) {
      const car = race.cars[0]!;
      race.step([{ ...driver.control(car), box: 'soft' }]);
      if (car.pit && car.pit.phase !== 'entry' && car.pit.phase !== 'exit') maxInLane = Math.max(maxInLane, car.state.vx);
    }
    expect(maxInLane).toBeGreaterThan(0);
    expect(maxInLane).toBeLessThanOrEqual(PIT_SPEED_MS + 1e-9);
  });

  it('stays deterministic with pit stops', () => {
    const a = run('bahrain', 200, { compound: 'soft' });
    const b = run('bahrain', 200, { compound: 'soft' });
    expect(a.race.hash()).toBe(b.race.hash());
  });
});

describe('AI and tyres', () => {
  function secondLap(compound: Compound, wear = 0) {
    const track = tracks.monza!;
    const race = new Race(track, { seed: 1, carCount: 1, compounds: [compound] });
    race.cars[0]!.tyres.wear = wear;
    const driver = new AutoDriver(track, undefined, { gripScale: 0.9 });
    for (let i = 0; i < Math.round(240 / SIM_DT); i++) {
      race.step([driver.control(race.cars[0]!)]);
      race.cars[0]!.tyres.wear = wear; // hold wear fixed to isolate it
      for (const e of race.events) if (e.type === 'lap') return e.time;
    }
    throw new Error('no lap');
  }

  it('drives to the grip it has: softs faster than hards, worn tyres slower than new', () => {
    expect(secondLap('soft')).toBeLessThan(secondLap('hard') - 1);
    expect(secondLap('medium', 1)).toBeGreaterThan(secondLap('medium') + 5);
  });
});
