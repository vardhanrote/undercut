import { createCarState, DEFAULT_CAR, NO_INPUT, stepCar, type CarParams, type CarState, type Controls } from './car';
import { Rng } from './rng';
import { Track, type TrackProjection } from './track';

export const SIM_DT = 1 / 120;
const SUBSTEPS = 2;
const GRASS_MU = 0.75;
/** Beyond this distance off the edge the car is put back on track. */
const RECOVER_BEYOND_M = 45;

export interface LapTiming {
  /** 0 = not yet crossed the line; 1 = on the first timed lap. */
  lap: number;
  lapStartTime: number;
  sectorStartTime: number;
  /** 0, 1 or 2. */
  sector: number;
  currentSectors: number[];
  lastLapTime: number | null;
  lastSectors: number[];
  bestLapTime: number | null;
  bestSectors: (number | null)[];
  currentLapValid: boolean;
  trackLimitStrikes: number;
}

export interface SimCar {
  id: number;
  params: CarParams;
  state: CarState;
  pos: TrackProjection;
  timing: LapTiming;
  offTrack: boolean;
  /** All four wheels past the track edge. */
  beyondLimits: boolean;
  /** Total distance covered since the start (m), for race order. */
  distance: number;
}

export type SimEvent =
  | { type: 'sector'; car: number; lap: number; sector: number; time: number; personalBest: boolean; overallBest: boolean }
  | { type: 'lap'; car: number; lap: number; time: number; valid: boolean; personalBest: boolean; overallBest: boolean }
  | { type: 'trackLimits'; car: number; lap: number; strikes: number; s: number }
  | { type: 'recovered'; car: number; s: number };

export interface RaceConfig {
  seed: number;
  carCount: number;
  params?: CarParams;
}

function newTiming(): LapTiming {
  return {
    lap: 0,
    lapStartTime: 0,
    sectorStartTime: 0,
    sector: 0,
    currentSectors: [],
    lastLapTime: null,
    lastSectors: [],
    bestLapTime: null,
    bestSectors: [null, null, null],
    currentLapValid: true,
    trackLimitStrikes: 0,
  };
}

/**
 * The deterministic race world. Call step() with one Controls per car; it advances
 * exactly SIM_DT seconds. Same seed + same inputs = same result, bit for bit.
 */
export class Race {
  readonly track: Track;
  readonly cars: SimCar[] = [];
  readonly rng: Rng;
  time = 0;
  tick = 0;
  /** Events produced by the last step() call. */
  events: SimEvent[] = [];
  bestLapTime: number | null = null;
  bestSectors: (number | null)[] = [null, null, null];

  constructor(track: Track, config: RaceConfig) {
    this.track = track;
    this.rng = new Rng(config.seed);
    const params = config.params ?? DEFAULT_CAR;
    for (let i = 0; i < config.carCount; i++) {
      // Staggered two-by-two grid behind the line, 8 m between rows.
      const s = track.wrapS(-10 - i * 8);
      const d = i % 2 === 0 ? 2.2 : -2.2;
      const p = track.pointAt(s, d);
      const state = createCarState(p.x, p.y, p.z, p.heading);
      this.cars.push({
        id: i,
        params,
        state,
        pos: track.project(p.x, p.y),
        timing: newTiming(),
        offTrack: false,
        beyondLimits: false,
        distance: -10 - i * 8,
      });
    }
  }

  step(inputs: readonly Controls[]): void {
    this.events = [];
    const dt = SIM_DT / SUBSTEPS;
    for (const car of this.cars) {
      const input = inputs[car.id] ?? NO_INPUT;
      const prevS = car.pos.s;
      const prevTime = this.time;
      for (let k = 0; k < SUBSTEPS; k++) {
        stepCar(car.params, car.state, input, this.surfaceFor(car), dt);
        car.pos = this.track.project(car.state.x, car.state.y, car.pos.index);
      }
      this.afterMove(car, prevS, prevTime);
    }
    this.time += SIM_DT;
    this.tick++;
  }

  private surfaceFor(car: SimCar) {
    const t = this.track;
    const i = car.pos.index;
    const offTrack = Math.abs(car.pos.d) > t.halfWidth + 0.6; // kerbs give ~0.6 m extra
    car.offTrack = offTrack;
    const trackHeading = Math.atan2(t.ty[i]!, t.tx[i]!);
    const along = Math.cos(car.state.heading - trackHeading);
    const drsAllowed = t.data.drsZones.some((z) => t.inRange(car.pos.s, z.start, z.end));
    return {
      mu: offTrack ? GRASS_MU : car.params.mu,
      extraDragN: offTrack ? 1200 + 40 * car.state.vx : 0,
      grade: t.slope[i]! * along,
      drsAllowed,
    };
  }

  private afterMove(car: SimCar, prevS: number, prevTime: number) {
    const t = this.track;
    const s = car.pos.s;
    car.state.z = t.sampleArray(t.z, s);

    let delta = s - prevS;
    if (delta < -t.length / 2) delta += t.length;
    else if (delta > t.length / 2) delta -= t.length;
    car.distance += delta;

    // Time at which the car crossed distance `boundary` during this step (linear interpolation).
    const crossTime = (from: number, to: number, boundary: number) => {
      const span = to - from;
      const f = span > 0 ? (boundary - from) / span : 1;
      return prevTime + Math.min(1, Math.max(0, f)) * SIM_DT;
    };

    const crossedLine = delta > 0 && prevS > t.length - 60 && s < 60;
    if (crossedLine) this.onLine(car, crossTime(prevS - t.length, s, 0));
    else if (delta > 0 && car.timing.lap > 0) {
      const [b1, b2] = t.data.sectors;
      if (car.timing.sector === 0 && prevS < b1 && s >= b1) this.onSector(car, 0, crossTime(prevS, s, b1));
      if (car.timing.sector === 1 && prevS < b2 && s >= b2) this.onSector(car, 1, crossTime(prevS, s, b2));
    }

    // Track limits: whole car past the edge line.
    const beyond = Math.abs(car.pos.d) > t.halfWidth + car.params.widthM / 2;
    if (beyond && !car.beyondLimits && car.timing.lap > 0) {
      car.timing.trackLimitStrikes++;
      car.timing.currentLapValid = false;
      this.events.push({ type: 'trackLimits', car: car.id, lap: car.timing.lap, strikes: car.timing.trackLimitStrikes, s });
    }
    car.beyondLimits = beyond;

    if (Math.abs(car.pos.d) > t.halfWidth + RECOVER_BEYOND_M) this.recover(car);
  }

  private onSector(car: SimCar, sector: number, at: number) {
    const tm = car.timing;
    const time = at - tm.sectorStartTime;
    tm.currentSectors[sector] = time;
    tm.sectorStartTime = at;
    tm.sector = sector + 1;
    this.emitSector(car, sector, time);
  }

  private emitSector(car: SimCar, sector: number, time: number) {
    const tm = car.timing;
    const pb = tm.currentLapValid && (tm.bestSectors[sector] == null || time < tm.bestSectors[sector]!);
    const ob = tm.currentLapValid && (this.bestSectors[sector] == null || time < this.bestSectors[sector]!);
    if (pb) tm.bestSectors[sector] = time;
    if (ob) this.bestSectors[sector] = time;
    this.events.push({ type: 'sector', car: car.id, lap: tm.lap, sector, time, personalBest: pb, overallBest: ob });
  }

  private onLine(car: SimCar, at: number) {
    const tm = car.timing;
    if (tm.lap > 0 && tm.sector === 2) {
      const s3 = at - tm.sectorStartTime;
      tm.currentSectors[2] = s3;
      this.emitSector(car, 2, s3);
      const lapTime = at - tm.lapStartTime;
      const valid = tm.currentLapValid;
      const pb = valid && (tm.bestLapTime == null || lapTime < tm.bestLapTime);
      const ob = valid && (this.bestLapTime == null || lapTime < this.bestLapTime);
      if (pb) tm.bestLapTime = lapTime;
      if (ob) this.bestLapTime = lapTime;
      tm.lastLapTime = lapTime;
      tm.lastSectors = [...tm.currentSectors];
      this.events.push({ type: 'lap', car: car.id, lap: tm.lap, time: lapTime, valid, personalBest: pb, overallBest: ob });
    }
    // Start the next lap (also the first crossing from the grid). A lap that skipped
    // a sector (e.g. after a recovery) restarts without being timed.
    tm.lap++;
    tm.lapStartTime = at;
    tm.sectorStartTime = at;
    tm.sector = 0;
    tm.currentSectors = [];
    tm.currentLapValid = true;
  }

  private recover(car: SimCar) {
    const p = this.track.pointAt(car.pos.s, 0);
    Object.assign(car.state, { x: p.x, y: p.y, z: p.z, heading: p.heading, vx: 0, vy: 0, yawRate: 0, steer: 0 });
    car.pos = this.track.project(p.x, p.y, car.pos.index);
    car.timing.currentLapValid = false;
    this.events.push({ type: 'recovered', car: car.id, s: car.pos.s });
  }

  /** Cars sorted by distance covered (race order). */
  order(): SimCar[] {
    return [...this.cars].sort((a, b) => b.distance - a.distance);
  }

  /** FNV-1a hash of every car's physical state: for determinism checks and replays. */
  hash(): string {
    const buf = new Float64Array(this.cars.length * 6 + 1);
    let k = 0;
    buf[k++] = this.time;
    for (const c of this.cars) {
      const s = c.state;
      buf[k++] = s.x;
      buf[k++] = s.y;
      buf[k++] = s.heading;
      buf[k++] = s.vx;
      buf[k++] = s.vy;
      buf[k++] = s.yawRate;
    }
    const bytes = new Uint8Array(buf.buffer);
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i]!;
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
}
