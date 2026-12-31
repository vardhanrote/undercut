import { describe, expect, it } from 'vitest';
import { AutoDriver } from '@undercut/sim';
import { DriveSession } from '@/lib/game/session';
import type { RaceWorld } from '@/lib/game/world';
import { packWorld, unpackWorld } from './pack';
import { calibrateGrip, runWhatIf } from './run';

/** A headless 3-lap Monza race with the autopilot driving, stopped once lap `until` starts. */
function raceTo(until: number) {
  const s = new DriveSession('monza', undefined, 3);
  const ai = new AutoDriver(s.track, s.car.params);
  s.controlOverride = () => ai.control(s.car);
  s.input.onFirstInput?.();
  for (let f = 0; f < 60 * 60 * 10 && s.car.timing.lap < until; f++) s.update(1 / 60);
  return s;
}

function fingerprint(w: RaceWorld) {
  return w.race.cars.map((c) => [c.state.x, c.state.y, c.state.vx, c.tyres.wear, c.energy.storeJ, c.timing.lap, c.position]);
}

describe('What-If snapshots', () => {
  const s = raceTo(2);

  it('kept a snapshot at the start of each lap so far', () => {
    expect([...s.snapshots.keys()]).toEqual([1, 2]);
  });

  it('a world rebuilt from a snapshot races on bit for bit like the original', () => {
    const clone = unpackWorld(packWorld(s.world, 'monza'), s.track);
    expect(clone).not.toBe(s.world);
    expect(fingerprint(clone)).toEqual(fingerprint(s.world));
    const a = new AutoDriver(s.track, s.car.params);
    const b = new AutoDriver(s.track, s.car.params);
    for (let i = 0; i < 3000; i++) {
      s.world.step(true, a.control(s.world.race.cars[0]!));
      clone.step(true, b.control(clone.race.cars[0]!));
    }
    expect(fingerprint(clone)).toEqual(fingerprint(s.world));
  });
});

describe('What-If re-runs', () => {
  const s = raceTo(3);

  it('matches the bot to a target lap time', () => {
    const g = calibrateGrip(s.track, s.car.params, 99);
    expect(g).toBeGreaterThan(0.7);
    expect(g).toBeLessThan(0.96);
  }, 60_000);

  it('races a snapshot to the flag following a different pit plan', () => {
    const world = unpackWorld(s.snapshots.get(2)!, s.track);
    const r = runWhatIf(world, { plan: [{ lap: 2, compound: 'soft' }], grip: 0.88 });
    expect(r.position).toBeGreaterThanOrEqual(1);
    expect(r.position).toBeLessThanOrEqual(8);
    expect(r.stops).toEqual([{ lap: 2, compound: 'soft' }]);
    expect(r.time).not.toBeNull();
    expect(new Set(r.order).size).toBe(8);
  }, 60_000);

  it('the same plan from the same snapshot gives the same result (deterministic)', () => {
    const a = runWhatIf(unpackWorld(s.snapshots.get(2)!, s.track), { plan: [], grip: 0.88 });
    const b = runWhatIf(unpackWorld(s.snapshots.get(2)!, s.track), { plan: [], grip: 0.88 });
    expect(a).toEqual(b);
    expect(a.stops).toEqual([]);
  }, 60_000);
});
