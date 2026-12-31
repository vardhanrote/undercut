/**
 * The perception layer (5 to 10 Hz): sends sensor frames to the vision worker, tracks the cars
 * it finds, and turns boxes into what the pit crew needs: the car ahead and behind, gap,
 * closing rate, who it is, and whether our car has run off the track.
 *
 * Runs in the browser main thread but does no model work itself; the worker does that.
 */
import { closingSPerLap, distanceFromHeight, gapSeconds, matchLivery, type LiveryCandidate } from './estimate';
import { FRONT_RIG, HALF_CAR_M, REAR_RIG, SENSOR_RANGE_M, VIEW_H, VIEW_W, type SensorView } from './sensors';
import { Kalman1D, Tracker, type Box } from './tracker';
import type { WorkerIn, WorkerOut } from './vision.worker';

export interface SensorCar {
  trackId: number;
  view: SensorView;
  /** Box in view pixels (0..320 x 0..160). */
  box: Box;
  /** Best guess at who it is (driver code), from livery colour; null if unsure. */
  code: string | null;
  /** Centre-to-centre distance (m), like the timing screen's gaps. */
  distanceM: number;
  /** Positive when the distance shrinks (m/s). */
  closingMps: number;
  gapS: number;
  closingSPerLap: number;
}

export interface PerceptionSnapshot {
  status: 'off' | 'loading' | 'ready' | 'error';
  error: string | null;
  threads: number;
  /** Detector runs per second, measured. */
  hz: number;
  detMs: number;
  segMs: number;
  cars: SensorCar[];
  ahead: SensorCar | null;
  behind: SensorCar | null;
  /** track-seg says the ground just ahead of the nose is run-off or grass. */
  offTrack: boolean;
  /** Excursions seen by track-seg this race. */
  excursions: number;
  /** Latest tone-mapped frame (320 x 320 RGBA) when the overlay asked for it. */
  image: Uint8ClampedArray | null;
  seg: Uint8Array | null;
}

export interface FrameMeta {
  /** Sim time of the capture (s). */
  time: number;
  /** Player speed (m/s). */
  speed: number;
  /** Lap time used to express closing rates per lap (s). */
  lapS: number;
}

/** Minimum spacing between detector runs (s): caps perception at about 8 Hz. */
const MIN_INTERVAL_S = 0.12;
/** Run track-seg on every Nth frame (it is the slower model and the ground changes slowly). */
const SEG_EVERY = 3;
/** Share of the patch ahead of the nose that must be run-off or grass to count as off track. */
const OFF_SHARE = 0.6;
/** A car must sit within this share of the image centre to be "the car ahead/behind". */
const CENTRE_BAND = 0.36;
/** Boxes shorter than this (px) are too small to read a livery colour from. */
const MIN_COLOUR_PX = 9;

interface CarMemory {
  dist: Kalman1D;
  votes: Map<string, number>;
}

export class Perception {
  private worker: Worker | null = null;
  private busy = false;
  private frameId = 0;
  private lastSent = -Infinity;
  private pending: FrameMeta | null = null;
  private lastMeta: FrameMeta | null = null;
  private trackers: Record<SensorView, Tracker> = { front: new Tracker(), rear: new Tracker() };
  private memory = new Map<string, CarMemory>();
  private runs: number[] = [];
  private offStreak = 0;
  private lastExcursionAt = -Infinity;
  /** Excursions not yet collected by the tactical layer. */
  private newExcursions = 0;
  private listeners = new Set<() => void>();
  wantImage = false;

  snapshot: PerceptionSnapshot = {
    status: 'off',
    error: null,
    threads: 0,
    hz: 0,
    detMs: 0,
    segMs: 0,
    cars: [],
    ahead: null,
    behind: null,
    offTrack: false,
    excursions: 0,
    image: null,
    seg: null,
  };

  /** Who might be in view: cars near the player on the public timing screen, with liveries. */
  constructor(private readonly candidates: () => LiveryCandidate[]) {}

  start() {
    if (this.worker) return;
    this.set({ status: 'loading', error: null });
    this.worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<WorkerOut>) => this.onMessage(e.data);
    this.worker.onerror = (e) => this.set({ status: 'error', error: e.message || 'Vision worker failed to start' });
    this.send({ type: 'init' });
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.busy = false;
    this.trackers.front.reset();
    this.trackers.rear.reset();
    this.memory.clear();
    this.set({ status: 'off', cars: [], ahead: null, behind: null, offTrack: false, image: null, seg: null, hz: 0 });
  }

  /** True when the worker is free and enough time has passed: render a frame now. */
  wantsFrame(time: number): boolean {
    return this.snapshot.status === 'ready' && !this.busy && time - this.lastSent >= MIN_INTERVAL_S;
  }

  /** Hand over a frame: linear float RGBA, 320 x 320, bottom row first (as WebGL reads it). */
  submit(linear: Float32Array, meta: FrameMeta) {
    if (!this.worker || this.busy) return;
    this.busy = true;
    this.lastSent = meta.time;
    this.pending = meta;
    const id = ++this.frameId;
    this.send({ type: 'frame', id, linear, seg: id % SEG_EVERY === 0, wantImage: this.wantImage }, [linear.buffer]);
  }

  /** Excursions since the last call (for the tactical layer's incidents). */
  drainExcursions(): number {
    const n = this.newExcursions;
    this.newExcursions = 0;
    return n;
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = () => this.snapshot;

  private send(m: WorkerIn, transfer: Transferable[] = []) {
    this.worker?.postMessage(m, transfer);
  }

  private set(patch: Partial<PerceptionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  private onMessage(m: WorkerOut) {
    if (m.type === 'ready') {
      this.set({ status: 'ready', threads: m.threads });
      return;
    }
    if (m.type === 'error') {
      this.busy = false;
      this.set({ status: 'error', error: m.message });
      return;
    }
    this.busy = false;
    const meta = this.pending;
    if (!meta) return;
    const dt = this.lastMeta ? Math.max(0.01, meta.time - this.lastMeta.time) : 0.2;
    this.lastMeta = meta;

    const now = performance.now();
    this.runs = this.runs.filter((t) => now - t < 2000);
    this.runs.push(now);

    // Split the stacked image back into its two views.
    const split: Record<SensorView, (Box & { colour: [number, number, number] | null })[]> = { front: [], rear: [] };
    for (const d of m.dets) {
      const cy = (d.y0 + d.y1) / 2;
      const view: SensorView = cy < VIEW_H ? 'front' : 'rear';
      const off = view === 'front' ? 0 : VIEW_H;
      split[view].push({ ...d, y0: Math.max(0, d.y0 - off), y1: Math.min(VIEW_H, d.y1 - off) });
    }

    const candidates = this.candidates();
    const cars: SensorCar[] = [];
    const alive = new Set<string>();
    for (const view of ['front', 'rear'] as const) {
      const dets = split[view];
      const tracks = this.trackers[view].update(dets, dt);
      const rig = view === 'front' ? FRONT_RIG : REAR_RIG;
      const fov = rig.fov;
      const offset = Math.abs(rig.eye[0]) + HALF_CAR_M;
      for (const t of tracks) {
        const key = `${view}-${t.id}`;
        alive.add(key);
        const h = t.box.y1 - t.box.y0;
        const measured = distanceFromHeight(h, fov, VIEW_H, rig.boxHeightM) + offset;
        if (measured > SENSOR_RANGE_M) continue;
        let mem = this.memory.get(key);
        if (!mem) {
          mem = { dist: new Kalman1D(measured, 30, Math.max(1, (measured * 0.08) ** 2), 25), votes: new Map() };
          this.memory.set(key, mem);
        } else {
          mem.dist.predict(dt);
          mem.dist.update(measured);
        }
        // Colour vote from the detection this track matched (nearest centre).
        const match = nearest(dets, t.box);
        if (match?.colour && h >= MIN_COLOUR_PX) {
          const hit = matchLivery(match.colour, candidates);
          if (hit) mem.votes.set(hit.code, (mem.votes.get(hit.code) ?? 0) + 0.2 + Math.min(1, hit.margin * 20));
        }
        const code = null as string | null; // assigned below, one car per code
        const distanceM = Math.max(1, mem.dist.x);
        const closingMps = -mem.dist.v;
        cars.push({
          trackId: t.id,
          view,
          box: t.box,
          code,
          distanceM,
          closingMps,
          gapS: gapSeconds(distanceM, meta.speed),
          closingSPerLap: closingSPerLap(closingMps, meta.speed, meta.lapS),
        });
      }
    }
    for (const k of [...this.memory.keys()]) if (!alive.has(k)) this.memory.delete(k);
    assignCodes(cars, (c) => this.memory.get(`${c.view}-${c.trackId}`)?.votes);

    const inBand = (c: SensorCar) => Math.abs((c.box.x0 + c.box.x1) / 2 - VIEW_W / 2) < VIEW_W * CENTRE_BAND;
    // Stick with the car we were already following while it stays in view (it drifts off-centre
    // through corners); otherwise take the nearest car near the middle of the picture.
    const nearestIn = (view: SensorView, prev: SensorCar | null) =>
      (prev && cars.find((c) => c.view === view && c.trackId === prev.trackId)) ??
      cars.filter((c) => c.view === view && inBand(c)).sort((a, b) => a.distanceM - b.distanceM)[0] ??
      null;

    let offTrack = this.snapshot.offTrack;
    let excursions = this.snapshot.excursions;
    if (m.seg) {
      offTrack = offTrackFromSeg(m.seg);
      this.offStreak = offTrack ? this.offStreak + 1 : 0;
      // Two seg frames in a row, at most one excursion per 4 s.
      if (this.offStreak === 2 && meta.time - this.lastExcursionAt > 4) {
        this.lastExcursionAt = meta.time;
        excursions++;
        this.newExcursions++;
      }
    }

    this.set({
      hz: this.runs.length / 2,
      detMs: m.detMs,
      segMs: m.seg ? m.segMs : this.snapshot.segMs,
      cars,
      ahead: nearestIn('front', this.snapshot.ahead),
      behind: nearestIn('rear', this.snapshot.behind),
      offTrack,
      excursions,
      image: m.image ?? (this.wantImage ? this.snapshot.image : null),
      seg: m.seg ?? this.snapshot.seg,
    });
  }
}

function nearest<T extends Box>(dets: T[], b: Box): T | null {
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  let best: T | null = null;
  let bd = Infinity;
  for (const d of dets) {
    const dd = Math.hypot((d.x0 + d.x1) / 2 - cx, (d.y0 + d.y1) / 2 - cy);
    if (dd < bd) {
      bd = dd;
      best = d;
    }
  }
  return bd < Math.max(12, (b.y1 - b.y0) * 1.5) ? best : null;
}

/**
 * Names tracked cars from their colour votes, strongest claim first, each driver code used at
 * most once (two tracks can't both be the same car). A claim needs enough votes and a majority
 * of that track's votes; otherwise the car stays unnamed.
 */
export function assignCodes<T extends { code: string | null }>(cars: T[], votesOf: (c: T) => Map<string, number> | undefined) {
  const claims: { car: T; code: string; v: number }[] = [];
  for (const car of cars) {
    const votes = votesOf(car);
    if (!votes) continue;
    let total = 0;
    for (const v of votes.values()) total += v;
    for (const [code, v] of votes) if (v >= 0.5 && v / total > 0.5) claims.push({ car, code, v });
  }
  claims.sort((a, b) => b.v - a.v);
  const used = new Set<string>();
  for (const c of claims) {
    if (used.has(c.code) || c.car.code !== null) continue;
    c.car.code = c.code;
    used.add(c.code);
  }
}

/**
 * Off track: in the front view (top half of the 80 x 80 class map), the patch of ground just
 * ahead of the nose is mostly run-off or grass. Kerbs count as track, as the rules say.
 */
export function offTrackFromSeg(map: Uint8Array, size = 80): boolean {
  const viewRows = size / 2;
  let ground = 0;
  let off = 0;
  for (let y = viewRows - 7; y < viewRows - 1; y++) {
    for (let x = Math.floor(size * 0.38); x < Math.ceil(size * 0.62); x++) {
      const k = map[y * size + x]!;
      if (k === 0) continue;
      ground++;
      if (k === 3 || k === 4) off++;
    }
  }
  return ground >= 12 && off / ground >= OFF_SHARE;
}
