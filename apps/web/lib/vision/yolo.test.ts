import { describe, expect, it } from 'vitest';
import { decodeDetections, decodeSegmentation, iou, letterbox } from './yolo';

describe('letterbox', () => {
  it('fits a 16:9 frame with grey bars top and bottom', () => {
    const w = 640;
    const h = 360;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
    const lb = letterbox(rgba, w, h, 320);
    expect(lb.scale).toBe(2);
    expect(lb.padX).toBe(0);
    expect(lb.padY).toBe(70); // 180 px of image, 70 px bars above and below
    expect(lb.data[0]).toBeCloseTo(114 / 255); // top bar
    expect(lb.data[160 * 320 + 160]).toBe(1); // image
  });
});

describe('decodeDetections', () => {
  /** Two anchors, one class, laid out [cx..., cy..., w..., h..., score...]. */
  const out = (rows: [number, number, number, number, number][]) => {
    const n = rows.length;
    const a = new Float32Array(5 * n);
    rows.forEach((r, i) => r.forEach((v, k) => (a[k * n + i] = v)));
    return a;
  };

  it('maps boxes back to source pixels and drops weak ones', () => {
    const d = decodeDetections(out([[160, 160, 20, 10, 0.9], [50, 50, 10, 10, 0.1]]), 2, 1, { scale: 2, padX: 0, padY: 40 });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ x0: 300, x1: 340, y0: 230, y1: 250, cls: 0 });
  });

  it('suppresses overlapping duplicates, keeping the strongest', () => {
    const d = decodeDetections(out([[100, 100, 20, 20, 0.6], [101, 100, 20, 20, 0.9], [200, 100, 20, 20, 0.5]]), 3, 1, { scale: 1, padX: 0, padY: 0 });
    expect(d.map((x) => x.score)).toEqual([expect.closeTo(0.9), expect.closeTo(0.5)]);
  });
});

describe('iou', () => {
  it('is 1 for the same box and 0 for disjoint ones', () => {
    const a = { x0: 0, y0: 0, x1: 10, y1: 10, score: 1, cls: 0 };
    expect(iou(a, a)).toBe(1);
    expect(iou(a, { ...a, x0: 20, x1: 30 })).toBe(0);
  });
});

describe('decodeSegmentation', () => {
  it('paints each region inside its box where the mask is positive', () => {
    // Two anchors, two classes, one mask coefficient, 4x4 prototypes (input 320 -> 80 px per cell).
    const anchors = 2;
    const rows = [
      // cx, cy, w, h, score class 0, score class 1, coefficient
      [80, 160, 160, 320, 0.9, 0.0, 1],
      [240, 160, 160, 320, 0.0, 0.8, -1],
    ];
    const out0 = new Float32Array(7 * anchors);
    rows.forEach((r, i) => r.forEach((v, k) => (out0[k * anchors + i] = v)));
    // Prototype: +1 on the top two rows, -1 on the bottom two.
    const protos = new Float32Array(16).map((_, p) => (p < 8 ? 1 : -1));
    const map = decodeSegmentation(out0, protos, anchors, 2, 1, 4);
    // Class 0 (left half, coefficient +1): top rows only. Class 1 (right half, -1): bottom rows only.
    expect(Array.from(map)).toEqual([1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 2, 2, 0, 0, 2, 2]);
  });
});
