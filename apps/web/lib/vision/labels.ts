/**
 * Turns the exporter's label pass into training labels. The label pass is an unlit render where
 * the red channel holds the ground class (`class * SEG_STEP`) and the green channel holds the
 * car id (`(id + 1) * CAR_STEP`); anything else is black. Pure: no DOM, no three.
 */

/** Mirrors `SEG` / `SEG_STEP` in @undercut/trackside (kept here so this module stays DOM-free). */
export const SEG_STEP = 40;
export const SEG_CLASS_COUNT = 5; // other, track, kerb, runoff, grass
export const CAR_STEP = 20;

export interface CarBox {
  id: number;
  /** Inclusive pixel bounds, top-left origin. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Visible pixels of this car. */
  pixels: number;
}

export interface DecodedLabels {
  /** One class index per pixel, row-major, top-left origin. Cars count as "other" (0). */
  classes: Uint8Array;
  boxes: CarBox[];
}

/**
 * @param px RGBA bytes as read from WebGL (`flipY` true: row 0 is the bottom of the image).
 */
export function decodeLabelPixels(px: Uint8Array, w: number, h: number, flipY = true): DecodedLabels {
  const classes = new Uint8Array(w * h);
  const boxes = new Map<number, CarBox>();
  for (let row = 0; row < h; row++) {
    const y = flipY ? h - 1 - row : row;
    for (let x = 0; x < w; x++) {
      const o = (row * w + x) * 4;
      const g = px[o + 1]!;
      if (g > CAR_STEP / 2) {
        const id = Math.round(g / CAR_STEP) - 1;
        const b = boxes.get(id);
        if (b) {
          if (x < b.x0) b.x0 = x;
          if (x > b.x1) b.x1 = x;
          if (y < b.y0) b.y0 = y;
          if (y > b.y1) b.y1 = y;
          b.pixels++;
        } else boxes.set(id, { id, x0: x, y0: y, x1: x, y1: y, pixels: 1 });
        continue; // a car hides the ground: class stays 0
      }
      const k = Math.round(px[o]! / SEG_STEP);
      classes[y * w + x] = k < SEG_CLASS_COUNT ? k : 0;
    }
  }
  return { classes, boxes: [...boxes.values()].sort((a, b) => a.id - b.id) };
}

export interface BoxFilter {
  /** Drop cars with fewer visible pixels than this. */
  minPixels: number;
  /** Drop boxes thinner than this on either side (px). */
  minSide: number;
}

export const DEFAULT_FILTER: BoxFilter = { minPixels: 24, minSide: 4 };

/** Visible car boxes as YOLO detection lines: `class cx cy w h`, all normalised to 0..1. */
export function yoloDetectLines(boxes: CarBox[], w: number, h: number, f: BoxFilter = DEFAULT_FILTER): string[] {
  const out: string[] = [];
  for (const b of boxes) {
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    if (b.pixels < f.minPixels || bw < f.minSide || bh < f.minSide) continue;
    const cx = (b.x0 + bw / 2) / w;
    const cy = (b.y0 + bh / 2) / h;
    out.push(`0 ${cx.toFixed(6)} ${cy.toFixed(6)} ${(bw / w).toFixed(6)} ${(bh / h).toFixed(6)}`);
  }
  return out;
}

/** Class mask as greyscale bytes (class * 50), easy to eyeball and to read back in Python. */
export const MASK_SCALE = 50;
export function maskToGrey(classes: Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(classes.length * 4);
  for (let i = 0; i < classes.length; i++) {
    const v = classes[i]! * MASK_SCALE;
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
