import { describe, expect, it } from 'vitest';
import { SEG, SEG_STEP as TRACKSIDE_STEP } from '@undercut/trackside/three';
import { CAR_STEP, SEG_STEP, decodeLabelPixels, maskToGrey, yoloDetectLines } from './labels';

/** Build an RGBA buffer, top-left origin, from a per-pixel function. */
function image(w: number, h: number, f: (x: number, y: number) => [number, number]) {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g] = f(x, y);
      const o = (y * w + x) * 4;
      px[o] = r;
      px[o + 1] = g;
      px[o + 3] = 255;
    }
  return px;
}

describe('decodeLabelPixels', () => {
  it('matches the trackside encoding', () => {
    expect(SEG_STEP).toBe(TRACKSIDE_STEP);
  });

  it('reads ground classes and car boxes', () => {
    // 10x6: top half grass, bottom half track, car 2 at x 3..5, y 2..4.
    const px = image(10, 6, (x, y) => {
      if (x >= 3 && x <= 5 && y >= 2 && y <= 4) return [0, (2 + 1) * CAR_STEP];
      return [(y < 3 ? SEG.grass : SEG.track) * SEG_STEP, 0];
    });
    const d = decodeLabelPixels(px, 10, 6, false);
    expect(d.boxes).toEqual([{ id: 2, x0: 3, y0: 2, x1: 5, y1: 4, pixels: 9 }]);
    expect(d.classes[0]).toBe(SEG.grass);
    expect(d.classes[5 * 10 + 9]).toBe(SEG.track);
    expect(d.classes[3 * 10 + 4]).toBe(0); // under the car
  });

  it('flips WebGL rows so y counts from the top', () => {
    // Bottom row (row 0 in WebGL order) is kerb.
    const px = image(4, 3, (_x, row) => [(row === 0 ? SEG.kerb : SEG.track) * SEG_STEP, 0]);
    const d = decodeLabelPixels(px, 4, 3, true);
    expect(d.classes[2 * 4]).toBe(SEG.kerb);
    expect(d.classes[0]).toBe(SEG.track);
  });

  it('survives small rounding in the red channel', () => {
    const px = image(1, 1, () => [SEG.runoff * SEG_STEP + 3, 0]);
    expect(decodeLabelPixels(px, 1, 1).classes[0]).toBe(SEG.runoff);
  });
});

describe('yoloDetectLines', () => {
  it('normalises boxes and drops specks', () => {
    const lines = yoloDetectLines(
      [
        { id: 1, x0: 10, y0: 20, x1: 29, y1: 29, pixels: 150 },
        { id: 2, x0: 0, y0: 0, x1: 1, y1: 1, pixels: 4 },
      ],
      100,
      50,
    );
    expect(lines).toEqual(['0 0.200000 0.500000 0.200000 0.200000']);
  });
});

describe('maskToGrey', () => {
  it('scales classes to visible greys', () => {
    const g = maskToGrey(new Uint8Array([0, 4]));
    expect([g[0], g[4], g[7]]).toEqual([0, 200, 255]);
  });
});
