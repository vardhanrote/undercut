import { describe, expect, it } from 'vitest';
import { closingSPerLap, distanceFromHeight, focalPx, gapSeconds, matchLivery } from './estimate';
import { meanColour, toneMapFrame, toTensor } from './frame';
import { Kalman1D, Tracker, type Box } from './tracker';

const box = (cx: number, cy: number, w: number, h: number, score = 0.9): Box => ({ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2, score });

describe('Kalman1D', () => {
  it('learns a constant rate from noisy-free measurements', () => {
    const k = new Kalman1D(0, 1, 1);
    for (let i = 1; i <= 30; i++) {
      k.predict(0.2);
      k.update(i * 2); // 10 units per second
    }
    expect(k.v).toBeCloseTo(10, 0);
    expect(k.x).toBeCloseTo(60, 0);
  });
});

describe('Tracker', () => {
  it('confirms a car on its second sighting and keeps its id while it moves', () => {
    const t = new Tracker();
    expect(t.update([box(100, 50, 40, 20)], 0.2)).toHaveLength(0);
    const a = t.update([box(104, 50, 42, 21)], 0.2);
    expect(a).toHaveLength(1);
    const id = a[0]!.id;
    const b = t.update([box(108, 50, 44, 22)], 0.2);
    expect(b[0]!.id).toBe(id);
  });

  it('coasts through a missed frame, then drops the track after too many', () => {
    const t = new Tracker({ maxMisses: 2 });
    t.update([box(100, 50, 40, 20)], 0.2);
    t.update([box(100, 50, 40, 20)], 0.2);
    expect(t.update([], 0.2)).toHaveLength(1); // one miss: still reported (predicted)
    expect(t.update([], 0.2)).toHaveLength(1);
    expect(t.update([], 0.2)).toHaveLength(0);
  });

  it('keeps two cars apart', () => {
    const t = new Tracker();
    t.update([box(60, 50, 30, 15), box(200, 50, 30, 15)], 0.2);
    const r = t.update([box(62, 50, 30, 15), box(198, 50, 30, 15)], 0.2);
    expect(r).toHaveLength(2);
    expect(new Set(r.map((x) => x.id)).size).toBe(2);
  });

  it('forgets an unconfirmed one-frame false alarm', () => {
    const t = new Tracker();
    t.update([box(60, 50, 30, 15)], 0.2);
    t.update([], 0.2);
    expect(t.update([box(260, 50, 30, 15)], 0.2)).toHaveLength(0);
  });
});

describe('estimates', () => {
  it('distance halves when the box height doubles', () => {
    const f = focalPx(90, 160);
    expect(f).toBeCloseTo(80);
    expect(distanceFromHeight(8, 90, 160, 1)).toBeCloseTo(10);
    expect(distanceFromHeight(16, 90, 160, 1)).toBeCloseTo(5);
  });

  it('turns metres into a time gap and closing speed into seconds per lap', () => {
    expect(gapSeconds(80, 80)).toBe(1);
    expect(closingSPerLap(2, 80, 80)).toBe(2); // 2 m/s at 80 m/s over an 80 s lap
  });

  it('matches a shaded livery to the right team and tells white from grey', () => {
    const cands = [
      { code: 'RED', hex: '#E8002D' },
      { code: 'TEA', hex: '#00A3A1' },
      { code: 'WHI', hex: '#F2F0EB' },
      { code: 'GRY', hex: '#4A5058' },
    ];
    expect(matchLivery([120, 5, 25], cands)!.code).toBe('RED'); // red in shade
    expect(matchLivery([10, 90, 88], cands)!.code).toBe('TEA');
    expect(matchLivery([230, 228, 220], cands)!.code).toBe('WHI');
    expect(matchLivery([70, 76, 84], cands)!.code).toBe('GRY');
  });
});

describe('frame', () => {
  it('tone-maps linear light, flips rows, and keeps black black', () => {
    // 1 x 2 image: bottom row (first in memory) white-ish, top row black.
    const lin = new Float32Array([4, 4, 4, 1, 0, 0, 0, 1]);
    const out = toneMapFrame(lin, 1, 2);
    expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 255]); // top row now black
    expect(out[4]).toBeGreaterThan(240);
  });

  it('mid-grey lands where three.js puts it', () => {
    // three.js ACES (exposure 1, with its /0.6) maps linear 0.18 to about 0.21 linear, sRGB ~127.
    const out = toneMapFrame(new Float32Array([0.18, 0.18, 0.18, 1]), 1, 1);
    expect(out[0]).toBeGreaterThan(118);
    expect(out[0]).toBeLessThan(136);
  });

  it('packs RGBA into planes', () => {
    const t = toTensor(new Uint8ClampedArray([255, 0, 51, 255]), 1);
    expect(t[0]).toBe(1);
    expect(t[1]).toBe(0);
    expect(t[2]).toBeCloseTo(0.2);
  });

  it('averages the bodywork and skips dark pixels', () => {
    const w = 8;
    const rgba = new Uint8ClampedArray(w * w * 4);
    for (let p = 0; p < w * w; p++) rgba.set([200, 10, 10, 255], p * 4);
    rgba.set([0, 0, 0, 255], (3 * w + 3) * 4); // a dark pixel in the middle
    expect(meanColour(rgba, w, { x0: 0, y0: 0, x1: 8, y1: 8 })).toEqual([200, 10, 10]);
  });
});
