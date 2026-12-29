import { describe, expect, it } from 'vitest';
import { TEAMS, TRACKS } from '@undercut/data';
import { AutoDriver, ENERGY, Race, RivalDriver, SIM_DT, Track, type RaceConfig, type SimEvent } from '../src';

const monza = new Track(TRACKS.monza);
const bahrain = new Track(TRACKS.bahrain);

function grandPrix(track: Track, config: Partial<RaceConfig> = {}, maxSeconds = 600) {
  const race = new Race(track, { seed: 3, carCount: 8, laps: 3, wearScale: 4, ...config });
  const drivers = race.cars.map((c) => new RivalDriver(track, undefined, { pace: TEAMS[c.id]!.pace }));
  const events: SimEvent[] = [];
  let minStore = Infinity;
  for (let i = 0; i < maxSeconds / SIM_DT && !race.finished; i++) {
    race.step(race.cars.map((c) => drivers[c.id]!.control(c, race)));
    events.push(...race.events);
    for (const c of race.cars) minStore = Math.min(minStore, c.energy.storeJ);
  }
  return { race, events, minStore };
}

describe('grand prix with eight cars', () => {
  const reversed = [7, 6, 5, 4, 3, 2, 1, 0];
  const monzaRace = grandPrix(monza, { grid: reversed });

  it('finishes: everyone takes the flag in a full classification', () => {
    const { race, events } = monzaRace;
    expect(race.finished).toBe(true);
    expect(race.classification).toHaveLength(8);
    expect(new Set(race.classification).size).toBe(8);
    expect(events.filter((e) => e.type === 'chequered')).toHaveLength(1);
  });

  it('nobody crashes out: no recoveries and only light contact', () => {
    const { events } = monzaRace;
    expect(events.some((e) => e.type === 'recovered')).toBe(false);
    const hard = events.filter((e) => e.type === 'contact' && e.closingSpeed > 8);
    expect(hard.length).toBeLessThanOrEqual(2);
  });

  it('faster cars overtake from a reversed grid', () => {
    const { race, events } = monzaRace;
    expect(events.filter((e) => e.type === 'overtake').length).toBeGreaterThan(5);
    // The two quickest cars started at the back and should have gained places.
    expect(race.classification.indexOf(0)).toBeLessThan(5);
    expect(race.classification.indexOf(1)).toBeLessThan(6);
  });

  it('wears tyres and works the battery within its limits', () => {
    const { race, minStore } = monzaRace;
    for (const c of race.cars) {
      expect(c.tyres.wear).toBeGreaterThan(0.1);
      expect(c.energy.storeJ).toBeLessThanOrEqual(ENERGY.storeJ);
    }
    expect(minStore).toBeGreaterThanOrEqual(0);
    expect(minStore).toBeLessThan(ENERGY.storeJ * 0.8);
  });

  it('reports intervals that add up to the gap to the leader', () => {
    const { race } = grandPrix(monza, {}, 60);
    const order = race.order();
    let sum = 0;
    for (const c of order.slice(1)) sum += c.interval!;
    expect(order[0]!.interval).toBeNull();
    expect(sum).toBeCloseTo(order[order.length - 1]!.gapToLeader!, 1);
  });

  it('runs a clean race at Bahrain too', () => {
    const { race, events } = grandPrix(bahrain, { laps: 2 });
    expect(race.finished).toBe(true);
    expect(events.some((e) => e.type === 'recovered')).toBe(false);
  }, 60_000);

  it('is deterministic with eight cars', () => {
    const a = grandPrix(monza, {}, 30).race.hash();
    const b = grandPrix(monza, {}, 30).race.hash();
    expect(a).toBe(b);
  }, 30_000);
});

describe('car-to-car physics', () => {
  function pair(gap: number, lateral = 0) {
    const race = new Race(monza, { seed: 1, carCount: 2 });
    const place = (id: number, s: number, d: number) => {
      const p = monza.pointAt(s, d);
      Object.assign(race.cars[id]!.state, { x: p.x, y: p.y, heading: p.heading, vx: 75, vy: 0, yawRate: 0 });
      race.cars[id]!.pos = monza.project(p.x, p.y);
    };
    place(0, 300, 0);
    place(1, 300 - gap, lateral);
    return race;
  }

  it('a car in the slipstream gains speed on the car ahead', () => {
    const race = pair(15);
    const ai = new AutoDriver(monza);
    for (let i = 0; i < 120; i++) race.step(race.cars.map((c) => ({ ...ai.control(c), throttle: 1, brake: 0, drs: false })));
    expect(race.cars[1]!.state.vx).toBeGreaterThan(race.cars[0]!.state.vx + 0.3);
  });

  it('no slipstream when the following car is off to one side', () => {
    const race = pair(15, 3.5);
    const ai = new AutoDriver(monza);
    for (let i = 0; i < 120; i++) race.step(race.cars.map((c) => ({ ...ai.control(c, { lineOffset: c.id === 1 ? 3.5 : 0 }), throttle: 1, brake: 0, drs: false })));
    expect(Math.abs(race.cars[1]!.state.vx - race.cars[0]!.state.vx)).toBeLessThan(0.3);
  });

  it('overlapping cars are pushed apart and the contact is reported once', () => {
    const race = pair(2);
    race.step([{ throttle: 0, brake: 0, steer: 0 }, { throttle: 0, brake: 0, steer: 0 }]);
    expect(race.events.filter((e) => e.type === 'contact')).toHaveLength(1);
    const [a, b] = race.cars;
    const ds = a!.pos.s - b!.pos.s;
    expect(Math.abs(ds) >= 5.3 || Math.abs(a!.pos.d - b!.pos.d) >= 1.9).toBe(true);
  });

  it('overtake mode is only granted within a second of the car ahead', () => {
    const race = new Race(monza, { seed: 1, carCount: 1 });
    race.step([{ throttle: 1, brake: 0, steer: 0, overtake: true }]);
    expect(race.cars[0]!.energy.overtake).toBe(false);
  });
});
