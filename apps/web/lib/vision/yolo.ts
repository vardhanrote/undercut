/**
 * Pre- and post-processing for the YOLO models, shared by the vision worker and dev tools.
 * Pure: works on plain arrays, so it runs in a Web Worker and in unit tests.
 */

export const INPUT = 320;

export interface Letterbox {
  /** NCHW float32 input, 0..1. */
  data: Float32Array;
  /** Source px per input px. */
  scale: number;
  padX: number;
  padY: number;
}

/**
 * Fits an RGBA image into INPUT x INPUT keeping its aspect ratio, grey padding (114, as YOLO
 * trains), nearest-neighbour sampling (fast and good enough at this size).
 */
export function letterbox(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, size = INPUT): Letterbox {
  const scale = Math.max(w / size, h / size);
  const nw = Math.round(w / scale);
  const nh = Math.round(h / scale);
  const padX = Math.floor((size - nw) / 2);
  const padY = Math.floor((size - nh) / 2);
  const plane = size * size;
  const data = new Float32Array(3 * plane).fill(114 / 255);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor((y + 0.5) * scale));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(w - 1, Math.floor((x + 0.5) * scale));
      const s = (sy * w + sx) * 4;
      const d = (y + padY) * size + (x + padX);
      data[d] = rgba[s]! / 255;
      data[plane + d] = rgba[s + 1]! / 255;
      data[2 * plane + d] = rgba[s + 2]! / 255;
    }
  }
  return { data, scale, padX, padY };
}

export interface Detection {
  /** Box in source-image pixels. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
  cls: number;
  /** Which output column it came from (segmentation needs it for the mask coefficients). */
  anchor?: number;
}

/** Intersection over union of two boxes. */
export function iou(a: Detection, b: Detection): number {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const union = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Decodes a YOLO detection head: `out` is [1, 4 + classes, anchors] (cx, cy, w, h in input
 * pixels, then class scores), as exported by Ultralytics. Returns boxes in source pixels after
 * per-class non-maximum suppression.
 */
export function decodeDetections(
  out: Float32Array,
  anchors: number,
  classes: number,
  lb: Pick<Letterbox, 'scale' | 'padX' | 'padY'>,
  minScore = 0.35,
  maxIou = 0.5,
): Detection[] {
  const found: Detection[] = [];
  for (let i = 0; i < anchors; i++) {
    let best = 0;
    let cls = 0;
    for (let c = 0; c < classes; c++) {
      const s = out[(4 + c) * anchors + i]!;
      if (s > best) {
        best = s;
        cls = c;
      }
    }
    if (best < minScore) continue;
    const cx = out[i]!;
    const cy = out[anchors + i]!;
    const bw = out[2 * anchors + i]!;
    const bh = out[3 * anchors + i]!;
    found.push({
      x0: (cx - bw / 2 - lb.padX) * lb.scale,
      y0: (cy - bh / 2 - lb.padY) * lb.scale,
      x1: (cx + bw / 2 - lb.padX) * lb.scale,
      y1: (cy + bh / 2 - lb.padY) * lb.scale,
      score: best,
      cls,
      anchor: i,
    });
  }
  found.sort((a, b) => b.score - a.score);
  const kept: Detection[] = [];
  for (const d of found) if (!kept.some((k) => k.cls === d.cls && iou(k, d) > maxIou)) kept.push(d);
  return kept;
}

/**
 * Decodes a YOLO-seg head into a class map at prototype resolution (protoSize x protoSize, in
 * input pixels / 4). `out0` is [1, 4 + classes + nm, anchors], `protos` is [1, nm, P, P].
 * Map values: 0 = nothing found, k + 1 = class k. Higher-scoring regions win overlaps.
 */
export function decodeSegmentation(
  out0: Float32Array,
  protos: Float32Array,
  anchors: number,
  classes: number,
  nm: number,
  protoSize: number,
  minScore = 0.3,
): Uint8Array {
  const dets = decodeDetections(out0, anchors, classes, { scale: 1, padX: 0, padY: 0 }, minScore, 0.5);
  const map = new Uint8Array(protoSize * protoSize);
  const plane = protoSize * protoSize;
  const k = protoSize / INPUT;
  const coeff = new Float32Array(nm);
  // Lowest score first so the best region is painted last.
  for (const d of dets.slice().reverse()) {
    const a = d.anchor!;
    for (let m = 0; m < nm; m++) coeff[m] = out0[(4 + classes + m) * anchors + a]!;
    const x0 = Math.max(0, Math.floor(d.x0 * k));
    const x1 = Math.min(protoSize, Math.ceil(d.x1 * k));
    const y0 = Math.max(0, Math.floor(d.y0 * k));
    const y1 = Math.min(protoSize, Math.ceil(d.y1 * k));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = y * protoSize + x;
        let v = 0;
        for (let m = 0; m < nm; m++) v += coeff[m]! * protos[m * plane + p]!;
        if (v > 0) map[p] = d.cls + 1; // sigmoid(v) > 0.5
      }
    }
  }
  return map;
}
