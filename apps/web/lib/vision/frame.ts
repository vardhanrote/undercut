/**
 * Turning the sensor cameras' raw render into the image the models were trained on. Pure, so it
 * runs in the vision worker and in unit tests.
 *
 * The game renders the two sensor views into a float render target, where three.js applies
 * neither tone mapping nor sRGB encoding. The training frames went to a canvas, which gets both
 * (ACES filmic, exposure 1). This applies the same two steps, so the models see what they saw
 * in training.
 */

/** Same ACES fit as three.js (`ACESFilmicToneMapping`), one channel set at a time. */
function aces(r: number, g: number, b: number, exposure: number, out: number[]) {
  const e = exposure / 0.6;
  r *= e;
  g *= e;
  b *= e;
  const ir = 0.59719 * r + 0.35458 * g + 0.04823 * b;
  const ig = 0.076 * r + 0.90834 * g + 0.01566 * b;
  const ib = 0.0284 * r + 0.13383 * g + 0.83777 * b;
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const fr = fit(ir);
  const fg = fit(ig);
  const fb = fit(ib);
  out[0] = Math.min(1, Math.max(0, 1.60475 * fr - 0.53108 * fg - 0.07367 * fb));
  out[1] = Math.min(1, Math.max(0, -0.10208 * fr + 1.10813 * fg - 0.00605 * fb));
  out[2] = Math.min(1, Math.max(0, -0.00327 * fr - 0.07276 * fg + 1.07602 * fb));
}

const SRGB_STEPS = 4096;
let srgbLut: Uint8Array | null = null;

/** Linear 0..1 -> sRGB byte, through a lookup table (100k pixels a frame). */
function srgbByte(v: number): number {
  if (!srgbLut) {
    srgbLut = new Uint8Array(SRGB_STEPS + 1);
    for (let i = 0; i <= SRGB_STEPS; i++) {
      const c = i / SRGB_STEPS;
      const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
      srgbLut[i] = Math.round(s * 255);
    }
  }
  return srgbLut[Math.round(v * SRGB_STEPS)]!;
}

/**
 * Linear float RGBA as read back from WebGL (bottom row first) -> tone-mapped sRGB RGBA bytes,
 * top row first.
 */
export function toneMapFrame(linear: Float32Array, w: number, h: number, exposure = 1): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const c = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4;
    const dst = y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      aces(linear[src + x]!, linear[src + x + 1]!, linear[src + x + 2]!, exposure, c);
      out[dst + x] = srgbByte(c[0]!);
      out[dst + x + 1] = srgbByte(c[1]!);
      out[dst + x + 2] = srgbByte(c[2]!);
      out[dst + x + 3] = 255;
    }
  }
  return out;
}

/** RGBA bytes of a size x size image -> NCHW float input, 0..1. */
export function toTensor(rgba: Uint8ClampedArray, size: number): Float32Array {
  const plane = size * size;
  const data = new Float32Array(3 * plane);
  for (let p = 0; p < plane; p++) {
    data[p] = rgba[p * 4]! / 255;
    data[plane + p] = rgba[p * 4 + 1]! / 255;
    data[2 * plane + p] = rgba[p * 4 + 2]! / 255;
  }
  return data;
}

/**
 * Average colour of the middle of a box (the inner half each way, where the bodywork is),
 * skipping near-black pixels (tyres, shadow, the cockpit). Returns sRGB 0..255, or null if the
 * box shows almost nothing but dark pixels.
 */
export function meanColour(
  rgba: Uint8ClampedArray,
  w: number,
  box: { x0: number; y0: number; x1: number; y1: number },
): [number, number, number] | null {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const x0 = Math.max(0, Math.floor(box.x0 + bw * 0.25));
  const x1 = Math.min(w, Math.ceil(box.x1 - bw * 0.25));
  const y0 = Math.max(0, Math.floor(box.y0 + bh * 0.25));
  const y1 = Math.ceil(box.y1 - bh * 0.25);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  let all = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      if (i + 2 >= rgba.length) continue;
      all++;
      const pr = rgba[i]!;
      const pg = rgba[i + 1]!;
      const pb = rgba[i + 2]!;
      if (pr + pg + pb < 60) continue;
      r += pr;
      g += pg;
      b += pb;
      n++;
    }
  }
  if (n < Math.max(4, all * 0.15)) return null;
  return [r / n, g / n, b / n];
}
