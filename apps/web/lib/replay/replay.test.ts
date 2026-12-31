import { describe, expect, it } from 'vitest';
import { AutoDriver } from '@undercut/sim';
import { DriveSession } from '@/lib/game/session';
import { highlights, shotsFor } from './director';
import { ReplayPlayer } from './player';

/** One headless 3-lap race at Monza with the autopilot driving the player. */
function race() {
  const s = new DriveSession('monza', undefined, 3);
  const ai = new AutoDriver(s.track, s.car.params);
  s.controlOverride = () => ai.control(s.car);
  s.input.onFirstInput?.();
  for (let f = 0; f < 60 * 60 * 10 && s.phase !== 'finished'; f++) s.update(1 / 60);
  return s;
}

describe('race recording, coach and AI Director', () => {
  const s = race();
  const codes = s.teams.map((t) => t.driver.code);
  const rec = s.recorder.build();

  it('finished and recorded every car at 10 Hz', () => {
    expect(s.phase).toBe('finished');
    const span = rec.times[rec.frames - 1]! - rec.times[0]!;
    expect(rec.frames / span).toBeGreaterThan(9.5);
    expect(rec.frames / span).toBeLessThan(10.5);
  });

  it('the coach saw every lap and fed the view and the profile', () => {
    expect(s.coachedLaps.length).toBeGreaterThanOrEqual(2);
    expect(s.coachedLaps[0]!.corners.map((c) => c.corner)).toEqual(s.zones.map((z) => z.name));
    const v = s.tacticalView();
    expect(v.coaching?.corners.length).toBe(s.zones.length);
    expect(s.bestTrace).not.toBeNull();
  });

  it('picks non-overlapping highlights in race order, opening at the start', () => {
    const h = highlights(rec, codes);
    expect(h.length).toBeGreaterThanOrEqual(3);
    expect(h[0]!.startT).toBeLessThan(15); // lights out, or a pass on the opening lap
    for (let i = 1; i < h.length; i++) expect(h[i]!.startT).toBeGreaterThanOrEqual(h[i - 1]!.endT);
    expect(h.some((x) => x.kind === 'finish')).toBe(true);
    for (const x of h) expect(x.title).not.toMatch(/undefined/);
  });

  it('the player replays poses and cuts between shots', () => {
    const h = highlights(rec, codes);
    const p = new ReplayPlayer(rec, h);
    const shots = shotsFor(h[0]!);
    expect(shots.length).toBeGreaterThan(1);
    const a = p.pose(0);
    p.advance(0.5);
    const b = p.pose(0);
    expect(Number.isFinite(a.x) && Number.isFinite(b.x)).toBe(true);
    let ended = false;
    p.onEnd = () => (ended = true);
    for (let i = 0; i < 2000 && !ended; i++) p.advance(0.1);
    expect(ended).toBe(true);
  });
});
