import type { TrackData } from '@undercut/data';

export interface TrackProjection {
  /** Index of the centreline point at or before the projection. */
  index: number;
  /** Distance along the lap, [0, length). */
  s: number;
  /** Signed lateral offset from the centreline; positive = left of travel direction. */
  d: number;
}

/**
 * Runtime track model built from TrackData: arc-length parameterised centreline with
 * tangents, left normals, curvature, elevation and slope, plus fast projection.
 */
export class Track {
  readonly data: TrackData;
  readonly n: number;
  readonly length: number;
  readonly step: number;
  readonly halfWidth: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  /** Unit tangent. */
  readonly tx: Float64Array;
  readonly ty: Float64Array;
  /** Signed curvature (1/m), positive = turning left. Smoothed. */
  readonly curvature: Float64Array;
  /** dz/ds along the centreline. */
  readonly slope: Float64Array;

  constructor(data: TrackData) {
    this.data = data;
    const n = data.points.length;
    this.n = n;
    this.length = data.lengthM;
    this.step = data.lengthM / n;
    this.halfWidth = data.widthM / 2;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.z = new Float64Array(n);
    this.tx = new Float64Array(n);
    this.ty = new Float64Array(n);
    this.curvature = new Float64Array(n);
    this.slope = new Float64Array(n);

    data.points.forEach(([px, py, pz], i) => {
      this.x[i] = px;
      this.y[i] = py;
      this.z[i] = pz;
    });

    const heading = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.wrap(i - 1);
      const b = this.wrap(i + 1);
      const dx = this.x[b]! - this.x[a]!;
      const dy = this.y[b]! - this.y[a]!;
      const len = Math.hypot(dx, dy) || 1;
      this.tx[i] = dx / len;
      this.ty[i] = dy / len;
      heading[i] = Math.atan2(dy, dx);
      this.slope[i] = (this.z[b]! - this.z[a]!) / (2 * this.step);
    }
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const h0 = heading[this.wrap(i - 1)]!;
      const h1 = heading[this.wrap(i + 1)]!;
      raw[i] = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)) / (2 * this.step);
    }
    // Moving average over ±6 points (about ±12 m) removes sampling noise.
    const w = 6;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -w; k <= w; k++) sum += raw[this.wrap(i + k)]!;
      this.curvature[i] = sum / (2 * w + 1);
    }
  }

  wrap(i: number): number {
    return ((i % this.n) + this.n) % this.n;
  }

  wrapS(s: number): number {
    return ((s % this.length) + this.length) % this.length;
  }

  /** Index of the point at or before distance s. */
  indexAt(s: number): number {
    return Math.floor(this.wrapS(s) / this.step) % this.n;
  }

  /** Linear interpolation of a per-point array at distance s. */
  sampleArray(arr: Float64Array, s: number): number {
    const u = this.wrapS(s) / this.step;
    const i = Math.floor(u) % this.n;
    const f = u - Math.floor(u);
    return arr[i]! * (1 - f) + arr[this.wrap(i + 1)]! * f;
  }

  /** World position of the point at distance s with lateral offset d (positive = left). */
  pointAt(s: number, d = 0): { x: number; y: number; z: number; heading: number } {
    const x = this.sampleArray(this.x, s);
    const y = this.sampleArray(this.y, s);
    const tx = this.sampleArray(this.tx, s);
    const ty = this.sampleArray(this.ty, s);
    const len = Math.hypot(tx, ty) || 1;
    return {
      x: x - (ty / len) * d,
      y: y + (tx / len) * d,
      z: this.sampleArray(this.z, s),
      heading: Math.atan2(ty, tx),
    };
  }

  /**
   * Project a world point onto the centreline. With a hint index, only a window around
   * it is searched (cars move at most a few metres per step); otherwise the full lap.
   */
  project(px: number, py: number, hint?: number): TrackProjection {
    let best = 0;
    let bestD2 = Infinity;
    const search = (i: number) => {
      const dx = px - this.x[i]!;
      const dy = py - this.y[i]!;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = i;
      }
    };
    if (hint === undefined) {
      for (let i = 0; i < this.n; i++) search(i);
    } else {
      for (let k = -40; k <= 40; k++) search(this.wrap(hint + k));
    }
    // Refine on the segment after (or before) the nearest point.
    const refine = (i0: number) => {
      const i1 = this.wrap(i0 + 1);
      const sx = this.x[i1]! - this.x[i0]!;
      const sy = this.y[i1]! - this.y[i0]!;
      const segLen2 = sx * sx + sy * sy || 1;
      const t = ((px - this.x[i0]!) * sx + (py - this.y[i0]!) * sy) / segLen2;
      return { i0, t };
    };
    let { i0, t } = refine(best);
    if (t < 0) ({ i0, t } = refine(this.wrap(best - 1)));
    t = Math.min(1, Math.max(0, t));
    const i1 = this.wrap(i0 + 1);
    const cx = this.x[i0]! + (this.x[i1]! - this.x[i0]!) * t;
    const cy = this.y[i0]! + (this.y[i1]! - this.y[i0]!) * t;
    const tx = this.tx[i0]!;
    const ty = this.ty[i0]!;
    // Left normal is (-ty, tx).
    const d = (px - cx) * -ty + (py - cy) * tx;
    return { index: i0, s: this.wrapS((i0 + t) * this.step), d };
  }

  /** True if s lies in [start, end) going forwards, handling zones that wrap over the line. */
  inRange(s: number, start: number, end: number): boolean {
    return start <= end ? s >= start && s < end : s >= start || s < end;
  }
}
