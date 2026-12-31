/**
 * Multi-object tracker for the car detector, in the spirit of SORT/ByteTrack: each track has a
 * constant-velocity Kalman filter on its box centre and height, detections are matched to the
 * predicted boxes by IoU (greedy, best first), and tracks need two hits to be confirmed and are
 * dropped after a few misses. Pure TypeScript: no DOM, unit-tested.
 */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
}

/** One-dimensional constant-velocity Kalman filter (position and rate). */
export class Kalman1D {
  x: number;
  v = 0;
  private p00: number;
  private p01 = 0;
  private p11: number;

  constructor(
    x: number,
    /** Process noise: how much the rate may change, per second squared. */
    private readonly q: number,
    /** Measurement noise (variance). */
    private readonly r: number,
    initialRateVar = 1,
  ) {
    this.x = x;
    this.p00 = r;
    this.p11 = initialRateVar;
  }

  predict(dt: number) {
    this.x += this.v * dt;
    // P = F P F' + Q, F = [[1, dt], [0, 1]], Q from a white-noise acceleration model.
    const q = this.q;
    const p00 = this.p00 + dt * (2 * this.p01 + dt * this.p11) + (q * dt ** 4) / 4;
    const p01 = this.p01 + dt * this.p11 + (q * dt ** 3) / 2;
    const p11 = this.p11 + q * dt * dt;
    this.p00 = p00;
    this.p01 = p01;
    this.p11 = p11;
  }

  update(z: number) {
    const s = this.p00 + this.r;
    const k0 = this.p00 / s;
    const k1 = this.p01 / s;
    const y = z - this.x;
    this.x += k0 * y;
    this.v += k1 * y;
    const p00 = (1 - k0) * this.p00;
    const p01 = (1 - k0) * this.p01;
    const p11 = this.p11 - k1 * this.p01;
    this.p00 = p00;
    this.p01 = p01;
    this.p11 = p11;
  }
}

export interface Track {
  id: number;
  /** Predicted (after an update: filtered) box. */
  box: Box;
  hits: number;
  misses: number;
  confirmed: boolean;
  /** Seconds since the track was born. */
  age: number;
}

interface Inner extends Track {
  cx: Kalman1D;
  cy: Kalman1D;
  h: Kalman1D;
  /** Width / height, smoothed. */
  aspect: number;
}

export interface TrackerOptions {
  /** Minimum IoU between a prediction and a detection to match them. */
  minIou: number;
  /** Hits needed before a track is reported. */
  confirmHits: number;
  /** Misses after which a confirmed track is dropped (unconfirmed: one miss). */
  maxMisses: number;
}

const DEFAULTS: TrackerOptions = { minIou: 0.2, confirmHits: 2, maxMisses: 3 };

function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const union = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return union > 0 ? inter / union : 0;
}

export class Tracker {
  private tracks: Inner[] = [];
  private nextId = 1;
  private readonly o: TrackerOptions;

  constructor(options: Partial<TrackerOptions> = {}) {
    this.o = { ...DEFAULTS, ...options };
  }

  /** Advance by dt seconds and fold in this frame's detections. Returns confirmed tracks. */
  update(dets: readonly Box[], dt: number): Track[] {
    for (const t of this.tracks) {
      t.cx.predict(dt);
      t.cy.predict(dt);
      t.h.predict(dt);
      t.age += dt;
      t.box = boxOf(t);
    }

    // Greedy IoU matching, best pair first.
    const pairs: [number, number, number][] = [];
    this.tracks.forEach((t, ti) =>
      dets.forEach((d, di) => {
        const v = iou(t.box, d);
        if (v >= this.o.minIou) pairs.push([v, ti, di]);
      }),
    );
    pairs.sort((a, b) => b[0] - a[0]);
    const usedT = new Set<number>();
    const usedD = new Set<number>();
    for (const [, ti, di] of pairs) {
      if (usedT.has(ti) || usedD.has(di)) continue;
      usedT.add(ti);
      usedD.add(di);
      const t = this.tracks[ti]!;
      const d = dets[di]!;
      const h = d.y1 - d.y0;
      t.cx.update((d.x0 + d.x1) / 2);
      t.cy.update((d.y0 + d.y1) / 2);
      t.h.update(h);
      t.aspect += ((d.x1 - d.x0) / Math.max(1, h) - t.aspect) * 0.4;
      t.box = { ...boxOf(t), score: d.score };
      t.hits++;
      t.misses = 0;
      if (t.hits >= this.o.confirmHits) t.confirmed = true;
    }

    this.tracks.forEach((t, ti) => {
      if (!usedT.has(ti)) t.misses++;
    });
    this.tracks = this.tracks.filter((t) => (t.confirmed ? t.misses <= this.o.maxMisses : t.misses === 0));

    dets.forEach((d, di) => {
      if (usedD.has(di)) return;
      const h = d.y1 - d.y0;
      const t: Inner = {
        id: this.nextId++,
        box: { ...d },
        hits: 1,
        misses: 0,
        confirmed: this.o.confirmHits <= 1,
        age: 0,
        // Pixel noise: a few px on position, more on height (boxes breathe).
        cx: new Kalman1D((d.x0 + d.x1) / 2, 400, 4, 400),
        cy: new Kalman1D((d.y0 + d.y1) / 2, 400, 4, 400),
        h: new Kalman1D(h, 200, 6, 100),
        aspect: (d.x1 - d.x0) / Math.max(1, h),
      };
      this.tracks.push(t);
    });

    return this.tracks.filter((t) => t.confirmed).map(({ id, box, hits, misses, confirmed, age }) => ({ id, box, hits, misses, confirmed, age }));
  }

  reset() {
    this.tracks = [];
  }
}

function boxOf(t: Inner): Box {
  const h = Math.max(1, t.h.x);
  const w = h * t.aspect;
  return { x0: t.cx.x - w / 2, x1: t.cx.x + w / 2, y0: t.cy.x - h / 2, y1: t.cy.x + h / 2, score: t.box.score };
}
