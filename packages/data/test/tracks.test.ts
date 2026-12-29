import { describe, expect, it } from 'vitest';
import { TRACKS, TRACK_IDS } from '../src';

describe.each(TRACK_IDS)('track %s', (id) => {
  const t = TRACKS[id];

  it('has evenly spaced points that close into a loop', () => {
    expect(t.points.length).toBeGreaterThan(1000);
    let total = 0;
    for (let i = 0; i < t.points.length; i++) {
      const [x0, y0] = t.points[i]!;
      const [x1, y1] = t.points[(i + 1) % t.points.length]!;
      const d = Math.hypot(x1 - x0, y1 - y0);
      expect(d).toBeGreaterThan(t.stepM * 0.8);
      expect(d).toBeLessThan(t.stepM * 1.2);
      total += d;
    }
    expect(Math.abs(total - t.lengthM) / t.lengthM).toBeLessThan(0.01);
  });

  it('turns through exactly one full circle', () => {
    let turn = 0;
    const n = t.points.length;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = t.points[(i - 1 + n) % n]!;
      const [bx, by] = t.points[i]!;
      const [cx, cy] = t.points[(i + 1) % n]!;
      const h1 = Math.atan2(by - ay, bx - ax);
      const h2 = Math.atan2(cy - by, cx - bx);
      turn += Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1));
    }
    expect(Math.abs(Math.abs(turn) - 2 * Math.PI)).toBeLessThan(0.01);
  });

  it('has corners, sectors and DRS zones inside the lap', () => {
    const inLap = (s: number) => s >= 0 && s < t.lengthM;
    expect(t.corners.length).toBeGreaterThanOrEqual(10);
    t.corners.forEach((c, i) => {
      expect(inLap(c.s)).toBe(true);
      if (i > 0) expect(c.s).toBeGreaterThanOrEqual(t.corners[i - 1]!.s);
    });
    expect(t.sectors[0]).toBeLessThan(t.sectors[1]);
    t.sectors.forEach((s) => expect(inLap(s)).toBe(true));
    expect(t.drsZones.length).toBeGreaterThanOrEqual(2);
    t.drsZones.forEach((z) => expect(inLap(z.start) && inLap(z.end)).toBe(true));
  });

  it('has a plausible reference lap', () => {
    expect(t.reference.lapTimeS).toBeGreaterThan(70);
    expect(t.reference.lapTimeS).toBeLessThan(100);
    expect(Math.max(...t.reference.speedKph)).toBeGreaterThan(300);
  });
});
