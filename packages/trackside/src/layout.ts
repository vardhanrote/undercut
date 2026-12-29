import { PIT_RAMP_M, Rng, boxAlong, pitLane, type Track } from '@undercut/sim';
import { CenterlineField } from './field';
import { BRANDS } from './brands';
import { venueStyle, type TimeOfDay, type VenueStyle } from './style';

export type Quality = 'low' | 'medium' | 'high';

/** Run-off surface beyond the track edge. */
export const RUNOFF = { grass: 0, gravel: 1, tarmac: 2 } as const;
/** What stands at the barrier line. */
export const BARRIER = { armco: 0, tyres: 1, pitWall: 2 } as const;

export interface SideLayout {
  /** Distance (m) from the centreline to the halfway line with any other part of the track. */
  clearance: Float32Array;
  /** Run-off width beyond the asphalt edge (m), kerb included. */
  runoff: Float32Array;
  /** Run-off surface, one of RUNOFF. */
  kind: Uint8Array;
  /** Barrier distance from the centreline (m). */
  barrier: Float32Array;
  /** Barrier type, one of BARRIER. */
  barrierKind: Uint8Array;
}

export type Side = 'left' | 'right';

export interface KerbRun {
  from: number;
  to: number;
  side: Side;
  kind: 'apex' | 'exit';
}

export interface Board {
  s: number;
  side: Side;
  offset: number;
  kind: 'brake' | 'corner' | 'drs';
  label: string;
  corner?: number;
}

export interface Stand {
  sFrom: number;
  sTo: number;
  side: Side;
  /** Distance from the centreline to the front of the stand. */
  offset: number;
  depth: number;
  rows: number;
}

export interface Prop {
  s: number;
  side: Side;
  offset: number;
}

export interface Tree {
  x: number;
  y: number;
  z: number;
  scale: number;
  variant: number;
}

export interface Terrain {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  heights: Float32Array;
}

export interface CornerInfo {
  number: number;
  label: string;
  s: number;
  minKph: number;
  dropKph: number;
  turn: Side;
}

export interface AdBoard {
  from: number;
  to: number;
  side: Side;
  /** Index into BRANDS. */
  brand: number;
}

export interface SkidZone {
  /** Start distance (m) and length of the braking marks. */
  s: number;
  length: number;
  /** Lateral offset (m, + = left) of the car's centre line through the zone. */
  offset: number;
}

export interface Layout {
  style: VenueStyle;
  quality: Quality;
  corners: CornerInfo[];
  left: SideLayout;
  right: SideLayout;
  kerbs: KerbRun[];
  boards: Board[];
  grandstands: Stand[];
  gantry: { s: number };
  /** Garages in front of the boxes; laneFrom/laneTo bound the pit wall (laneTo may pass the line). */
  pitBuilding: Stand & { length: number; laneFrom: number; laneTo: number };
  marshalPosts: Prop[];
  floodlights: Prop[];
  trees: Tree[];
  terrain: Terrain;
  adBoards: AdBoard[];
  sausages: Prop[];
  skids: SkidZone[];
}

const TREE_SHARE: Record<Quality, number> = { low: 0.3, medium: 0.6, high: 1 };
export const KERB_WIDTH = 1.3;

function hashString(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const sign = (side: Side) => (side === 'left' ? 1 : -1);
const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');

/** World (x, y) of the point at index i with lateral offset d (+ = left). */
function offsetPoint(t: Track, i: number, d: number) {
  return [t.x[i]! - t.ty[i]! * d, t.y[i]! + t.tx[i]! * d] as const;
}

/**
 * Distance along each side's normal to the medial axis with the rest of the circuit. For a
 * centreline point c_j, the point c_i + d*n is equidistant to c_i and c_j when
 * d = |c_j - c_i|^2 / (2 (c_j - c_i).n), so clearance is the minimum of that over all j.
 */
function computeClearance(t: Track, field: CenterlineField): Record<Side, Float32Array> {
  const cap = t.halfWidth + 140;
  const left = new Float32Array(t.n).fill(cap);
  const right = new Float32Array(t.n).fill(cap);
  for (let i = 0; i < t.n; i++) {
    const cx = t.x[i]!;
    const cy = t.y[i]!;
    const nx = -t.ty[i]!;
    const ny = t.tx[i]!;
    let l = cap;
    let r = cap;
    field.forEachNear(cx, cy, 2 * cap, (j) => {
      if (j === i) return;
      const dx = t.x[j]! - cx;
      const dy = t.y[j]! - cy;
      const dot = dx * nx + dy * ny;
      if (Math.abs(dot) < 1e-6) return;
      const d = (dx * dx + dy * dy) / (2 * Math.abs(dot));
      if (dot > 0) l = Math.min(l, d);
      else r = Math.min(r, d);
    });
    left[i] = l;
    right[i] = r;
  }
  return { left, right };
}

function analyseCorners(t: Track): CornerInfo[] {
  const ref = t.data.reference;
  const speedAt = (s: number) => {
    const n = ref.speedKph.length;
    const u = (((s % t.length) + t.length) % t.length) / ref.stepM;
    return ref.speedKph[Math.floor(u) % n]!;
  };
  return t.data.corners.map((c) => {
    let minKph = Infinity;
    for (let s = c.s - 60; s <= c.s + 60; s += 5) minKph = Math.min(minKph, speedAt(s));
    let entry = 0;
    for (let s = c.s - 400; s <= c.s - 20; s += 10) entry = Math.max(entry, speedAt(s));
    let k = 0;
    for (let s = c.s - 40; s <= c.s + 40; s += t.step) k += t.sampleArray(t.curvature, s);
    return {
      number: c.number,
      label: `${c.number}${c.letter ?? ''}`,
      s: c.s,
      minKph,
      dropKph: Math.max(0, entry - minKph),
      turn: k > 0 ? 'left' : 'right',
    };
  });
}

function emptySide(n: number): SideLayout {
  return {
    clearance: new Float32Array(n),
    runoff: new Float32Array(n).fill(7),
    kind: new Uint8Array(n),
    barrier: new Float32Array(n),
    barrierKind: new Uint8Array(n),
  };
}

function findKerbs(t: Track): KerbRun[] {
  const tight = (i: number) => Math.abs(t.curvature[i]!) > 1 / 170;
  // Start scanning on a straight so no run is split by the array wrap.
  let start = 0;
  while (start < t.n && tight(start)) start++;
  const runs: KerbRun[] = [];
  let runFrom = -1;
  let gap = 0;
  const flush = (endExclusive: number) => {
    const len = endExclusive - runFrom;
    if (len >= 6) {
      const mid = t.wrap(runFrom + Math.floor(len / 2));
      const inside: Side = t.curvature[mid]! > 0 ? 'left' : 'right';
      runs.push({ from: t.wrap(runFrom + Math.floor(len * 0.15)), to: t.wrap(runFrom + Math.ceil(len * 0.85)), side: inside, kind: 'apex' });
      runs.push({ from: t.wrap(runFrom + Math.floor(len * 0.6)), to: t.wrap(endExclusive + 15), side: other(inside), kind: 'exit' });
    }
    runFrom = -1;
  };
  for (let k = 0; k <= t.n; k++) {
    const i = start + k;
    if (tight(t.wrap(i))) {
      if (runFrom < 0) runFrom = i;
      gap = 0;
    } else if (runFrom >= 0 && ++gap > 5) {
      flush(i - gap + 1);
      gap = 0;
    }
  }
  if (runFrom >= 0) flush(start + t.n);
  return runs;
}

/** Indices from `from` to `to` inclusive, walking forward over the wrap. */
function* span(t: Track, from: number, to: number) {
  const len = (to - from + t.n) % t.n;
  for (let k = 0; k <= len; k++) yield t.wrap(from + k);
}

export function buildLayout(track: Track, opts: { quality: Quality; time?: TimeOfDay }): Layout {
  const t = track;
  const n = t.n;
  const hw = t.halfWidth;
  const style = venueStyle(t.data, opts.time);
  const field = new CenterlineField(t);
  const sides: Record<Side, SideLayout> = { left: emptySide(n), right: emptySide(n) };
  const clearance = computeClearance(t, field);
  sides.left.clearance = clearance.left;
  sides.right.clearance = clearance.right;
  const corners = analyseCorners(t);
  const idx = (s: number) => t.indexAt(s);

  // --- Run-off: wide gravel or tarmac outside corners, tapering in and out. ---
  for (const c of corners) {
    const outside = other(c.turn);
    const width = Math.min(40, Math.max(12, (c.minKph - 60) / 3.5));
    const kind = c.minKph > 150 ? RUNOFF.gravel : c.dropKph > 120 ? RUNOFF.tarmac : RUNOFF.gravel;
    for (let s = c.s - 100; s <= c.s + 200; s += t.step) {
      const u = s < c.s - 40 ? (s - (c.s - 100)) / 60 : s > c.s + 140 ? 1 - (s - (c.s + 140)) / 60 : 1;
      const w = 7 + (width - 7) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u))));
      const i = idx(s);
      const o = sides[outside];
      if (w > o.runoff[i]!) o.runoff[i] = w;
      if (u > 0.3) {
        o.kind[i] = kind;
        o.barrierKind[i] = BARRIER.tyres;
      }
      const inner = sides[c.turn];
      if (u > 0.3 && inner.kind[i] === RUNOFF.grass && Math.abs(s - c.s) < 60) inner.runoff[i] = Math.max(inner.runoff[i]!, 5);
    }
  }

  // --- Pit lane along the main straight, on the inside of the lap. ---
  // Same lane the sim drives cars through: it spans the line and is sized from the real pit loss.
  const lane = pitLane(t);
  const pitSide: Side = lane.side === 1 ? 'left' : 'right';
  const pitFrom = lane.entry + PIT_RAMP_M;
  const pitTo = lane.entry + lane.length - PIT_RAMP_M; // past the line: idx() wraps
  for (let s = pitFrom; s <= pitTo; s += t.step) {
    const i = idx(s);
    const p = sides[pitSide];
    p.runoff[i] = 2;
    p.kind[i] = RUNOFF.tarmac;
    p.barrierKind[i] = BARRIER.pitWall;
  }

  // --- Barriers: behind the run-off, never past the halfway line to another section. ---
  for (const side of ['left', 'right'] as const) {
    const L = sides[side];
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) raw[i] = Math.min(hw + L.runoff[i]! + (L.barrierKind[i] === BARRIER.pitWall ? 0.5 : 2), L.clearance[i]! - 1);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -5; k <= 5; k++) sum += raw[t.wrap(i + k)]!;
      L.barrier[i] = Math.max(hw + 2, Math.min(sum / 11, L.clearance[i]! - 1));
      L.runoff[i] = Math.max(1, Math.min(L.runoff[i]!, L.barrier[i]! - hw));
    }
  }

  const kerbs = findKerbs(t);

  // --- Boards: 150/100/50 m countdown before heavy braking, corner numbers, DRS. ---
  const boards: Board[] = [];
  const boardOffset = (s: number, side: Side) => sides[side].barrier[idx(s)]! - 0.8;
  for (const c of corners) {
    const outside = other(c.turn);
    if (c.dropKph >= 70) {
      const turnIn = c.s - 50;
      for (const dist of [150, 100, 50]) {
        const s = t.wrapS(turnIn - dist);
        boards.push({ s, side: outside, offset: boardOffset(s, outside), kind: 'brake', label: String(dist), corner: c.number });
      }
    }
    const s = t.wrapS(c.s - 25);
    boards.push({ s, side: outside, offset: boardOffset(s, outside), kind: 'corner', label: c.label, corner: c.number });
  }
  for (const z of t.data.drsZones) boards.push({ s: z.start, side: 'right', offset: boardOffset(z.start, 'right'), kind: 'drs', label: 'DRS' });

  // --- Grandstands: main straight opposite the pits, then the biggest braking zones. ---
  const standFits = (st: Stand) => {
    for (let s = st.sFrom; s <= st.sTo; s += 10) {
      const i = idx(s);
      for (const d of [st.offset, st.offset + st.depth + 4]) {
        const [x, y] = offsetPoint(t, i, sign(st.side) * d);
        if (field.nearest(x, y).dist < d - 1) return false; // crosses into another section's space
      }
    }
    return true;
  };
  const standAt = (sFrom: number, sTo: number, side: Side): Stand => {
    let offset = 0;
    for (let s = sFrom; s <= sTo; s += t.step) offset = Math.max(offset, sides[side].barrier[idx(s)]!);
    return { sFrom, sTo, side, offset: offset + 6, depth: 16, rows: 12 };
  };
  const grandstands: Stand[] = [];
  const main = standAt(t.length - 360, t.length - 100, other(pitSide));
  if (standFits(main)) grandstands.push(main);
  for (const c of [...corners].sort((a, b) => b.dropKph - a.dropKph).slice(0, 5)) {
    for (const side of [other(c.turn), c.turn]) {
      const st = standAt(c.s - 30, c.s + 60, side);
      if (standFits(st)) {
        grandstands.push(st);
        break;
      }
    }
    if (grandstands.length >= 5) break;
  }

  const boxFrom = lane.entry + lane.firstBox - 15;
  const boxTo = lane.entry + boxAlong(lane, 9) + 15;
  const pitBuilding = {
    laneFrom: pitFrom,
    laneTo: pitTo,
    sFrom: boxFrom,
    sTo: boxTo,
    side: pitSide,
    offset: hw + 14,
    depth: 16,
    rows: 0,
    length: boxTo - boxFrom,
  };

  // --- Marshal posts and floodlights, behind the barrier where there is room. ---
  const propAt = (s: number, prefer: Side, behind: number): Prop | null => {
    for (const side of [prefer, other(prefer)]) {
      const i = idx(s);
      const offset = sides[side].barrier[i]! + behind;
      if (offset < sides[side].clearance[i]! - 1) return { s, side, offset };
    }
    return null;
  };
  const roomier = (s: number): Side => (sides.left.clearance[idx(s)]! > sides.right.clearance[idx(s)]! ? 'left' : 'right');
  const marshalPosts = t.data.marshalPosts.map((s) => propAt(s, roomier(s), 2.5)).filter((p): p is Prop => !!p);
  const floodlights: Prop[] = [];
  if (style.floodlights) {
    const every = opts.quality === 'low' ? 90 : 60;
    for (let s = 0; s < t.length; s += every) {
      const p = propAt(s, roomier(s), 5);
      if (p) floodlights.push(p);
    }
  }

  // --- Terrain: a heightfield that follows the circuit's elevation, sitting just below it. ---
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, t.x[i]!);
    maxX = Math.max(maxX, t.x[i]!);
    minY = Math.min(minY, t.y[i]!);
    maxY = Math.max(maxY, t.y[i]!);
  }
  const margin = 700;
  const cell = opts.quality === 'low' ? 30 : 20;
  const x0 = minX - margin;
  const y0 = minY - margin;
  const nx = Math.ceil((maxX - minX + 2 * margin) / cell) + 1;
  const ny = Math.ceil((maxY - minY + 2 * margin) / cell) + 1;
  const heights = new Float32Array(nx * ny);
  const owner = field.nearestGrid(x0, y0, cell, nx, ny);
  for (let c = 0; c < nx * ny; c++) {
    const i = owner[c]!;
    const gx = c % nx;
    const gy = (c - gx) / nx;
    const dist = Math.hypot(x0 + gx * cell - t.x[i]!, y0 + gy * cell - t.y[i]!);
    // Just below the track surface close by, sinking gently further out.
    heights[c] = t.z[i]! - 0.35 - Math.min(1.5, Math.max(0, dist - 60) / 200);
  }
  const terrain: Terrain = { x0, y0, cell, nx, ny, heights };
  const heightAt = (x: number, y: number) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell));
    const fy = Math.min(ny - 1.001, Math.max(0, (y - y0) / cell));
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const ux = fx - ix;
    const uy = fy - iy;
    const h = (a: number, b: number) => heights[b * nx + a]!;
    return (h(ix, iy) * (1 - ux) + h(ix + 1, iy) * ux) * (1 - uy) + (h(ix, iy + 1) * (1 - ux) + h(ix + 1, iy + 1) * ux) * uy;
  };

  /** Nearest centreline point: grid owner, refined over the neighbouring indices. */
  const nearestFast = (x: number, y: number) => {
    const gx = Math.min(nx - 1, Math.max(0, Math.round((x - x0) / cell)));
    const gy = Math.min(ny - 1, Math.max(0, Math.round((y - y0) / cell)));
    const seed = owner[gy * nx + gx]!;
    let index = seed;
    let best = Infinity;
    for (let k = -40; k <= 40; k++) {
      const j = t.wrap(seed + k);
      const d = Math.hypot(t.x[j]! - x, t.y[j]! - y);
      if (d < best) {
        best = d;
        index = j;
      }
    }
    return { index, dist: best };
  };

  // --- Trees: seeded scatter, clear of barriers, stands and the pit building. ---
  const rng = new Rng(hashString(t.data.id));
  const want = Math.round(style.treeCount * TREE_SHARE[opts.quality]);
  const trees: Tree[] = [];
  const blocked: Stand[] = [...grandstands, pitBuilding];
  for (let attempt = 0; attempt < want * 6 && trees.length < want; attempt++) {
    const x = rng.range(minX - 500, maxX + 500);
    const y = rng.range(minY - 500, maxY + 500);
    const q = nearestFast(x, y);
    const i = q.index;
    const cross = t.tx[i]! * (y - t.y[i]!) - t.ty[i]! * (x - t.x[i]!);
    const side: Side = cross > 0 ? 'left' : 'right';
    if (q.dist < Math.max(hw + 10, sides[side].barrier[i]! + 12)) continue;
    const s = i * t.step;
    const inBlock = blocked.some((b) => b.side === side && s >= b.sFrom - 20 && s <= b.sTo + 20 && q.dist < b.offset + b.depth + 25);
    if (inBlock) continue;
    // Thin out the far field so density concentrates near the circuit, where it is seen.
    if (q.dist > 250 && rng.next() < 0.55) continue;
    trees.push({ x, y, z: heightAt(x, y), scale: rng.range(0.75, 1.35), variant: Math.floor(rng.next() * style.foliage.length) });
  }

  // --- Advertising hoardings: 12 m panels along the barriers, brands rotating. ---
  const adBoards: AdBoard[] = [];
  const panel = Math.max(4, Math.round(12 / t.step));
  for (const side of ['left', 'right'] as const) {
    const S = sides[side];
    let k = 0;
    for (let i = 0; i + panel < n; i += panel + 1) {
      const ok = (j: number) => S.barrierKind[j] !== BARRIER.pitWall && S.barrier[j]! < S.clearance[j]! - 2;
      if (!ok(i) || !ok(i + panel)) continue;
      adBoards.push({ from: i, to: i + panel, side, brand: (hashString(`${t.data.id}${side}`) + k++) % BRANDS.length });
    }
  }

  // --- Sausage kerbs behind the apex kerb at slow chicanes, to stop corner cutting. ---
  const sausages: Prop[] = [];
  for (const c of corners) {
    if (c.minKph > 130 || c.dropKph < 100) continue;
    for (let k = -2; k <= 2; k++) sausages.push({ s: t.wrapS(c.s + k * 4), side: c.turn, offset: hw + KERB_WIDTH + 0.9 });
  }

  // --- Skid marks: the braking zone before each heavy stop, on the outside line. ---
  const skids: SkidZone[] = corners
    .filter((c) => c.dropKph >= 70)
    .map((c) => ({ s: t.wrapS(c.s - 200), length: 150, offset: sign(other(c.turn)) * hw * 0.45 }));

  return {
    style,
    quality: opts.quality,
    corners,
    left: sides.left,
    right: sides.right,
    kerbs,
    boards,
    grandstands,
    gantry: { s: 0 },
    pitBuilding,
    marshalPosts,
    floodlights,
    trees,
    terrain,
    adBoards,
    sausages,
    skids,
  };
}
