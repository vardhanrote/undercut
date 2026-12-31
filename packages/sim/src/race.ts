import { createCarState, DEFAULT_CAR, NO_INPUT, speedOf, stepCar, type CarParams, type CarState, type Controls } from './car';
import { clipPowerW, createEnergy, deployLimitW, ENERGY, newLapEnergy, stepEnergy, type EnergyState } from './energy';
import { boxAlong, pitLane, stepPit, PIT_STOP_S, type PitLane, type PitState } from './pit';
import { Rng } from './rng';
import { Track, type TrackProjection } from './track';
import { createTyres, tyreGrip, wearTyres, type Compound, type TyreState } from './tyres';

export const SIM_DT = 1 / 120;
const SUBSTEPS = 2;
const GRASS_MU = 0.75;
/** Beyond this distance off the edge the car is put back on track. */
const RECOVER_BEYOND_M = 45;
/** Timing loops every LOOP_M metres give live intervals between cars. */
const LOOP_M = 50;
const LOOP_RING = 64;
/** Collision box (m). */
const CAR_LENGTH = 5.4;
const CAR_WIDTH = 1.95;
/** Slipstream reaches this far behind a car (m) and this wide either side of its line. */
const TOW_RANGE_M = 40;
const TOW_HALF_WIDTH_M = 1.8;
const TOW_MAX_DRAG_CUT = 0.3;
const DIRTY_AIR_RANGE_M = 20;
const DIRTY_AIR_GRIP_LOSS = 0.05;
/** Overtake mode needs the car ahead within this many seconds. */
export const OVERTAKE_WINDOW_S = 1.0;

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
  tyres: TyreState;
  energy: EnergyState;
  /** 1-based race position, updated every step. */
  position: number;
  /** Seconds to the car ahead / to the leader, from the timing loops. null for the leader. */
  interval: number | null;
  gapToLeader: number | null;
  finished: boolean;
  finishTime: number | null;
  /** Last timing loop crossed (absolute index) and the ring of crossing times. */
  loop: number;
  /** Loop index at the start: loops at or before it were never crossed by this car. */
  firstLoop: number;
  loopTimes: Float64Array;
  /** Set while the car is in the pit lane. */
  pit: PitState | null;
  /** Pit stops made. */
  stops: number;
}

export type SimEvent =
  | { type: 'sector'; car: number; lap: number; sector: number; time: number; personalBest: boolean; overallBest: boolean }
  | { type: 'lap'; car: number; lap: number; time: number; valid: boolean; personalBest: boolean; overallBest: boolean }
  | { type: 'trackLimits'; car: number; lap: number; strikes: number; s: number }
  | { type: 'recovered'; car: number; s: number }
  | { type: 'contact'; a: number; b: number; closingSpeed: number }
  | { type: 'overtake'; car: number; passed: number; position: number }
  | { type: 'chequered'; car: number; time: number }
  | { type: 'finish'; car: number; position: number; time: number }
  | { type: 'pitIn'; car: number; lap: number; compound: Compound }
  | { type: 'pitOut'; car: number; lap: number; compound: Compound };

export interface RaceConfig {
  seed: number;
  carCount: number;
  params?: CarParams;
  /** Race length in laps; omit for open practice (no chequered flag). */
  laps?: number;
  /** Car ids in grid order (pole first). Defaults to 0, 1, 2... */
  grid?: number[];
  /** Starting compound per car id. Defaults to mediums. */
  compounds?: Compound[];
  /** Multiplies tyre wear so short races still need managing. Default 1. */
  wearScale?: number;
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
  readonly laps: number | null;
  readonly wearScale: number;
  readonly pitLane: PitLane;
  /** The leader has completed the race distance. */
  chequered = false;
  /** Every car has taken the flag. */
  finished = false;
  /** Car ids in finishing order. */
  readonly classification: number[] = [];
  private contacts = new Set<number>();
  private towScale: Float64Array;
  private dirtyAir: Float64Array;

  constructor(track: Track, config: RaceConfig) {
    this.track = track;
    this.rng = new Rng(config.seed);
    this.laps = config.laps ?? null;
    this.wearScale = config.wearScale ?? 1;
    this.pitLane = pitLane(track);
    const params = config.params ?? DEFAULT_CAR;
    const grid = config.grid ?? Array.from({ length: config.carCount }, (_, i) => i);
    const slotOf = new Map(grid.map((id, slot) => [id, slot]));
    for (let i = 0; i < config.carCount; i++) {
      // Staggered two-by-two grid behind the line, 8 m between cars.
      const slot = slotOf.get(i) ?? i;
      const start = -10 - slot * 8;
      const s = track.wrapS(start);
      const d = slot % 2 === 0 ? 2.2 : -2.2;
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
        distance: start,
        tyres: createTyres(config.compounds?.[i] ?? 'medium'),
        energy: createEnergy('balanced'),
        position: slot + 1,
        interval: null,
        gapToLeader: null,
        finished: false,
        finishTime: null,
        loop: Math.floor(start / LOOP_M),
        firstLoop: Math.floor(start / LOOP_M),
        loopTimes: new Float64Array(LOOP_RING),
        pit: null,
        stops: 0,
      });
    }
    this.towScale = new Float64Array(config.carCount).fill(1);
    this.dirtyAir = new Float64Array(config.carCount).fill(1);
  }

  step(inputs: readonly Controls[]): void {
    this.events = [];
    const dt = SIM_DT / SUBSTEPS;
    this.computeTraffic();
    for (const car of this.cars) {
      const input = inputs[car.id] ?? NO_INPUT;
      const prevS = car.pos.s;
      const prevTime = this.time;
      if (car.pit) {
        this.stepInPit(car, prevS, prevTime);
        continue;
      }
      const e = car.energy;
      if (input.ersMode) e.mode = input.ersMode;
      e.overtake = Boolean(input.overtake) && this.overtakeAllowed(car);
      for (let k = 0; k < SUBSTEPS; k++) {
        const speed = Math.max(0, car.state.vx);
        const ice = ENERGY.iceW - clipPowerW(e, car.state.throttle, speed);
        const surf = this.surfaceFor(car);
        surf.powerW = ice + deployLimitW(e, speed);
        stepCar(car.params, car.state, input, surf, dt);
        const v = Math.max(0, car.state.vx);
        stepEnergy(
          e,
          {
            deployW: Math.max(0, car.state.driveForce * v - ice),
            brakePowerW: car.state.brakeForce * v,
            throttle: car.state.throttle,
            speed: v,
          },
          dt,
        );
        car.pos = this.track.project(car.state.x, car.state.y, car.pos.index);
      }
      this.afterMove(car, prevS, prevTime);
      if (input.box) this.maybeEnterPit(car, input.box, prevS);
    }
    this.time += SIM_DT;
    this.tick++;
    this.resolveContacts();
    this.updateOrder();
  }

  /** Overtake mode: racing, and within OVERTAKE_WINDOW_S of the car ahead. */
  overtakeAllowed(car: SimCar): boolean {
    return car.timing.lap > 0 && !car.finished && car.interval !== null && car.interval <= OVERTAKE_WINDOW_S;
  }

  /** Signed distance along the track from a to b, in (-L/2, L/2]. */
  private along(a: SimCar, b: SimCar): number {
    const L = this.track.length;
    let ds = b.pos.s - a.pos.s;
    if (ds > L / 2) ds -= L;
    else if (ds <= -L / 2) ds += L;
    return ds;
  }

  /** Slipstream and dirty air from the car directly ahead, fixed for the whole step. */
  private computeTraffic() {
    for (const car of this.cars) {
      let tow = 1;
      let grip = 1;
      for (const other of this.cars) {
        if (other === car || other.pit || car.pit) continue;
        const ds = this.along(car, other);
        if (ds <= 0 || ds > TOW_RANGE_M || Math.abs(other.pos.d - car.pos.d) > TOW_HALF_WIDTH_M) continue;
        tow = Math.min(tow, 1 - TOW_MAX_DRAG_CUT * (1 - ds / TOW_RANGE_M));
        if (ds < DIRTY_AIR_RANGE_M) grip = Math.min(grip, 1 - DIRTY_AIR_GRIP_LOSS * (1 - ds / DIRTY_AIR_RANGE_M));
      }
      this.towScale[car.id] = tow;
      this.dirtyAir[car.id] = grip;
    }
  }

  private surfaceFor(car: SimCar) {
    const t = this.track;
    const i = car.pos.index;
    const offTrack = Math.abs(car.pos.d) > t.halfWidth + 0.6; // kerbs give ~0.6 m extra
    car.offTrack = offTrack;
    const trackHeading = Math.atan2(t.ty[i]!, t.tx[i]!);
    const along = Math.cos(car.state.heading - trackHeading);
    const drsAllowed = t.data.drsZones.some((z) => t.inRange(car.pos.s, z.start, z.end));
    const grip = car.params.mu * tyreGrip(car.tyres) * this.dirtyAir[car.id]!;
    return {
      mu: offTrack ? GRASS_MU : grip,
      extraDragN: offTrack ? 1200 + 40 * car.state.vx : 0,
      grade: t.slope[i]! * along,
      drsAllowed,
      dragScale: this.towScale[car.id]!,
      powerW: undefined as number | undefined,
    };
  }

  /** Move a car along the track (da) and sideways (dl, positive = left). */
  private nudge(car: SimCar, da: number, dl: number) {
    const t = this.track;
    const i = car.pos.index;
    const tx = t.tx[i]!;
    const ty = t.ty[i]!;
    car.state.x += tx * da - ty * dl;
    car.state.y += ty * da + tx * dl;
    car.pos = t.project(car.state.x, car.state.y, i);
    car.distance += da;
  }

  /** Cars are boxes in the track frame: push overlapping pairs apart and trade speed. */
  private resolveContacts() {
    const now = new Set<number>();
    const n = this.cars.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.cars[i]!;
        const b = this.cars[j]!;
        if (a.pit || b.pit) continue;
        const ds = this.along(a, b);
        const dd = b.pos.d - a.pos.d;
        const penA = CAR_LENGTH - Math.abs(ds);
        const penL = CAR_WIDTH - Math.abs(dd);
        if (penA <= 0 || penL <= 0) continue;
        const key = i * n + j;
        now.add(key);
        let closing = 0;
        if (penA / CAR_LENGTH < penL / CAR_WIDTH) {
          // Nose to tail: separate along the track, rear car gives speed to the front car.
          const [rear, front] = ds > 0 ? [a, b] : [b, a];
          this.nudge(rear, -penA / 2, 0);
          this.nudge(front, penA / 2, 0);
          closing = rear.state.vx - front.state.vx;
          if (closing > 0) {
            const k = (closing * 1.3) / 2; // restitution 0.3, equal masses
            rear.state.vx -= k;
            front.state.vx += k;
          }
        } else {
          // Side by side: push apart sideways, scrub a little speed and sideways slip.
          const side = dd >= 0 ? 1 : -1;
          this.nudge(a, 0, (-side * penL) / 2);
          this.nudge(b, 0, (side * penL) / 2);
          closing = Math.abs(a.state.vy - b.state.vy);
          for (const c of [a, b]) {
            c.state.vy *= 0.5;
            c.state.vx *= 0.995;
          }
        }
        if (!this.contacts.has(key)) this.events.push({ type: 'contact', a: a.id, b: b.id, closingSpeed: Math.max(0, closing) });
      }
    }
    this.contacts = now;
  }

  private updateOrder() {
    const order = this.order();
    const leader = order[0]!;
    for (let p = 0; p < order.length; p++) {
      const car = order[p]!;
      const prev = car.position;
      car.position = p + 1;
      if (p === 0) {
        car.interval = null;
        car.gapToLeader = null;
      } else {
        car.interval = this.gapBetween(car, order[p - 1]!);
        car.gapToLeader = this.gapBetween(car, leader);
      }
      // Passing on track (not by finishing order shuffles after the flag).
      if (car.position < prev && car.timing.lap > 0 && !car.finished) {
        const passed = order[p + 1];
        if (passed) this.events.push({ type: 'overtake', car: car.id, passed: passed.id, position: car.position });
      }
    }
  }

  /** Seconds `car` is behind `ahead`, from the last timing loop both crossed. */
  private gapBetween(car: SimCar, ahead: SimCar): number {
    const k = car.loop;
    if (k > ahead.firstLoop && k > car.firstLoop && ahead.loop >= k && ahead.loop - k < LOOP_RING - 1) {
      const idx = ((k % LOOP_RING) + LOOP_RING) % LOOP_RING;
      return car.loopTimes[idx]! - ahead.loopTimes[idx]!;
    }
    return (ahead.distance - car.distance) / Math.max(10, speedOf(car.state));
  }

  /** Start a stop if the car has just passed the pit entry with a box request. */
  private maybeEnterPit(car: SimCar, compound: Compound, prevS: number) {
    const tm = car.timing;
    if (tm.lap < 1 || car.finished || this.chequered) return;
    if (this.laps !== null && tm.lap >= this.laps) return; // last lap: no stop
    const entry = this.pitLane.entry;
    if (!(prevS < entry && car.pos.s >= entry && car.pos.s - prevS < 60)) return;
    car.pit = {
      phase: 'entry',
      along: car.pos.s - entry,
      speed: Math.max(0, car.state.vx),
      boxAlong: boxAlong(this.pitLane, car.id),
      stopLeft: PIT_STOP_S,
      compound,
      entrySpeed: Math.max(0, car.state.vx),
      entryD: car.pos.d,
    };
    car.beyondLimits = false;
    this.events.push({ type: 'pitIn', car: car.id, lap: tm.lap, compound });
  }

  /** Kinematic move through the pit lane at the speed limit: no physics, no contact. */
  private stepInPit(car: SimCar, prevS: number, prevTime: number) {
    const p = car.pit!;
    const lane = this.pitLane;
    const r = stepPit(lane, p, SIM_DT);
    if (r.changed) {
      car.tyres = createTyres(p.compound);
      car.stops++;
    }
    const s = this.track.wrapS(lane.entry + Math.min(p.along, lane.length));
    const pt = this.track.pointAt(s, r.d);
    const st = car.state;
    Object.assign(st, {
      x: pt.x,
      y: pt.y,
      heading: pt.heading,
      vx: p.speed,
      vy: 0,
      yawRate: 0,
      steer: 0,
      wheelAngle: 0,
      throttle: p.phase === 'exit' ? 1 : 0.2,
      brake: 0,
      drsOpen: false,
      accelLat: 0,
      accelLong: 0,
      gripUseFront: 0,
      gripUseRear: 0,
      driveForce: 0,
      brakeForce: 0,
      gear: p.speed < 1 ? 1 : p.phase === 'exit' ? 3 : 2,
      rpm: p.speed < 1 ? car.params.idleRpm : 6500 + p.speed * 60,
    });
    car.offTrack = false;
    car.pos = this.track.project(pt.x, pt.y, car.pos.index);
    this.afterMove(car, prevS, prevTime, true);
    if (r.done) {
      car.pit = null;
      car.beyondLimits = false;
      this.events.push({ type: 'pitOut', car: car.id, lap: car.timing.lap, compound: car.tyres.compound });
    }
  }

  private afterMove(car: SimCar, prevS: number, prevTime: number, inPit = false) {
    const t = this.track;
    const s = car.pos.s;
    car.state.z = t.sampleArray(t.z, s);

    let delta = s - prevS;
    if (delta < -t.length / 2) delta += t.length;
    else if (delta > t.length / 2) delta -= t.length;
    const prevDistance = car.distance;
    car.distance += delta;
    if (delta > 0 && !inPit) wearTyres(car.tyres, car.state.gripUseFront, car.state.gripUseRear, delta, this.wearScale * (car.params.wearFactor ?? 1));

    // Timing loops: record when the car crossed each one.
    const newLoop = Math.floor(car.distance / LOOP_M);
    while (car.loop < newLoop) {
      car.loop++;
      const boundary = car.loop * LOOP_M;
      const f = delta > 0 ? (boundary - prevDistance) / delta : 1;
      const idx = ((car.loop % LOOP_RING) + LOOP_RING) % LOOP_RING;
      car.loopTimes[idx] = prevTime + Math.min(1, Math.max(0, f)) * SIM_DT;
    }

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

    if (inPit) return;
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
    // Chequered flag: the leader completes the distance; everyone else finishes on their next crossing.
    if (this.laps !== null && !car.finished && tm.lap > 0 && (tm.lap >= this.laps || this.chequered)) {
      if (!this.chequered) {
        this.chequered = true;
        this.events.push({ type: 'chequered', car: car.id, time: at });
      }
      car.finished = true;
      car.finishTime = at;
      this.classification.push(car.id);
      this.events.push({ type: 'finish', car: car.id, position: this.classification.length, time: at });
      if (this.classification.length === this.cars.length) this.finished = true;
    }
    newLapEnergy(car.energy);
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

  /** Race order: finishers in finishing order, then everyone else by distance covered. */
  order(): SimCar[] {
    const rank = new Map(this.classification.map((id, i) => [id, i]));
    return [...this.cars].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined || rb !== undefined) return (ra ?? Infinity) - (rb ?? Infinity);
      return b.distance - a.distance || a.id - b.id;
    });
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
