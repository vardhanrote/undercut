import type { Track } from '@undercut/sim';

export interface NearestQuery {
  /** Skip centreline points within `window` indices of this one (the section you are standing on). */
  excludeAround?: number;
  window?: number;
}

/**
 * Dense uniform grid over the centreline points (CSR layout) for fast spatial queries.
 * Used to keep run-off, barriers and scenery from crossing into another part of the circuit.
 */
export class CenterlineField {
  readonly cell = 20;
  private readonly gx0: number;
  private readonly gy0: number;
  private readonly gw: number;
  private readonly gh: number;
  private readonly start: Int32Array;
  private readonly items: Int32Array;

  constructor(readonly track: Track) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let i = 0; i < track.n; i++) {
      minX = Math.min(minX, track.x[i]!);
      maxX = Math.max(maxX, track.x[i]!);
      minY = Math.min(minY, track.y[i]!);
      maxY = Math.max(maxY, track.y[i]!);
    }
    this.gx0 = Math.floor(minX / this.cell);
    this.gy0 = Math.floor(minY / this.cell);
    this.gw = Math.floor(maxX / this.cell) - this.gx0 + 1;
    this.gh = Math.floor(maxY / this.cell) - this.gy0 + 1;
    const counts = new Int32Array(this.gw * this.gh + 1);
    const cellOf = new Int32Array(track.n);
    for (let i = 0; i < track.n; i++) {
      const c = (Math.floor(track.y[i]! / this.cell) - this.gy0) * this.gw + (Math.floor(track.x[i]! / this.cell) - this.gx0);
      cellOf[i] = c;
      counts[c + 1]!++;
    }
    for (let c = 0; c < this.gw * this.gh; c++) counts[c + 1]! += counts[c]!;
    this.start = counts;
    this.items = new Int32Array(track.n);
    const fill = counts.slice();
    for (let i = 0; i < track.n; i++) this.items[fill[cellOf[i]!]!++] = i;
  }

  /** Calls fn for every centreline point index whose grid cell is within the square of radius r. */
  forEachNear(x: number, y: number, r: number, fn: (i: number) => void) {
    const ax = Math.max(0, Math.floor((x - r) / this.cell) - this.gx0);
    const bx = Math.min(this.gw - 1, Math.floor((x + r) / this.cell) - this.gx0);
    const ay = Math.max(0, Math.floor((y - r) / this.cell) - this.gy0);
    const by = Math.min(this.gh - 1, Math.floor((y + r) / this.cell) - this.gy0);
    for (let gy = ay; gy <= by; gy++) {
      for (let gx = ax; gx <= bx; gx++) {
        const c = gy * this.gw + gx;
        for (let k = this.start[c]!; k < this.start[c + 1]!; k++) fn(this.items[k]!);
      }
    }
  }

  nearest(x: number, y: number, q: NearestQuery = {}): { index: number; dist: number } {
    const t = this.track;
    let best = -1;
    let bestD2 = Infinity;
    const win = q.window ?? 30;
    const visit = (i: number) => {
      if (q.excludeAround !== undefined) {
        const d = Math.abs(i - q.excludeAround);
        if (Math.min(d, t.n - d) <= win) return;
      }
      const dx = t.x[i]! - x;
      const dy = t.y[i]! - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = i;
      }
    };
    // Distance from the query to the grid's bounding box: rings closer than that are empty.
    const bx0 = this.gx0 * this.cell;
    const by0 = this.gy0 * this.cell;
    const outside = Math.hypot(Math.max(0, bx0 - x, x - (bx0 + this.gw * this.cell)), Math.max(0, by0 - y, y - (by0 + this.gh * this.cell)));
    for (let r = outside + this.cell; ; r *= 2) {
      this.forEachNear(x, y, r, visit);
      // A hit within r is exact: anything closer would lie inside the searched square.
      if (best >= 0 && Math.sqrt(bestD2) <= r) break;
      if (r > 1e6) break;
    }
    return { index: best, dist: Math.sqrt(bestD2) };
  }

  /**
   * Nearest centreline index for every cell centre of a grid (approximate Voronoi by
   * brushfire propagation). Far cheaper than one nearest() per cell.
   */
  nearestGrid(x0: number, y0: number, cell: number, nx: number, ny: number): Int32Array {
    const t = this.track;
    const owner = new Int32Array(nx * ny).fill(-1);
    const d2 = new Float64Array(nx * ny).fill(Infinity);
    let frontier: number[] = [];
    for (let i = 0; i < t.n; i++) {
      const gx = Math.round((t.x[i]! - x0) / cell);
      const gy = Math.round((t.y[i]! - y0) / cell);
      if (gx < 0 || gy < 0 || gx >= nx || gy >= ny) continue;
      const c = gy * nx + gx;
      const dx = x0 + gx * cell - t.x[i]!;
      const dy = y0 + gy * cell - t.y[i]!;
      const dd = dx * dx + dy * dy;
      if (dd < d2[c]!) {
        if (owner[c] === -1) frontier.push(c);
        d2[c] = dd;
        owner[c] = i;
      }
    }
    const queued = new Int32Array(nx * ny).fill(-1);
    for (let round = 0; frontier.length; round++) {
      const next: number[] = [];
      for (const c of frontier) {
        const cx = c % nx;
        const cy = (c - cx) / nx;
        const i = owner[c]!;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const gx = cx + ox;
            const gy = cy + oy;
            if ((ox === 0 && oy === 0) || gx < 0 || gy < 0 || gx >= nx || gy >= ny) continue;
            const nc = gy * nx + gx;
            const dx = x0 + gx * cell - t.x[i]!;
            const dy = y0 + gy * cell - t.y[i]!;
            const dd = dx * dx + dy * dy;
            if (dd < d2[nc]! - 1e-9) {
              if (queued[nc] !== round) {
                queued[nc] = round;
                next.push(nc);
              }
              d2[nc] = dd;
              owner[nc] = i;
            }
          }
        }
      }
      frontier = next;
    }
    return owner;
  }
}
