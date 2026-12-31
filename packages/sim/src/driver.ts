import { DEFAULT_CAR, GRAVITY, maxWheelAngle, speedOf, type CarParams, type Controls } from './car';
import { ENERGY, type EnergyMode } from './energy';
import { SIM_DT, type Race, type SimCar } from './race';
import type { Track } from './track';
import { tyreGrip } from './tyres';

export interface ProfileOptions {
  /**
   * Garage test driver: the axle that runs out of grip first sets the cornering speed
   * (aero and mechanical balance), and brake bias away from ideal costs braking.
   * Off by default, so races and the coach's reference lap are unchanged.
   */
  balanceAware?: boolean;
}

/** Ideal front brake bias for a car: static front weight plus load transfer under braking. */
export function idealBrakeBias(p: CarParams): number {
  return (p.wheelbaseM - p.cgToFrontM) / p.wheelbaseM + 0.12;
}

/** Share of the possible braking a given bias delivers (1 at the ideal). */
export function brakeEfficiency(p: CarParams): number {
  const ideal = idealBrakeBias(p);
  const raw = Math.min(ideal / p.brakeBiasFront, (1 - ideal) / (1 - p.brakeBiasFront), 1);
  return 1 - 0.5 * (1 - raw);
}

/**
 * Maximum speed at every centreline point: cornering limit from curvature (including
 * downforce), then braking and acceleration limits propagated around the lap.
 */
export function buildSpeedProfile(
  track: Track,
  p: CarParams = DEFAULT_CAR,
  gripScale = 0.9,
  opts: ProfileOptions = {},
): Float64Array {
  const n = track.n;
  const ds = track.step;
  const mu = p.mu * gripScale;
  const k = (0.5 * p.airDensity * p.clA) / p.massKg; // downforce per v^2 per kg
  const dragK = (0.5 * p.airDensity * p.cdA) / p.massKg;
  const vTop = 100;
  // Balance-aware: each axle is mu_i * (g + k_i v^2) with k_i its share of downforce over its share of weight.
  const L = p.wheelbaseM;
  const frontShare = (L - p.cgToFrontM) / L;
  const muF = mu * (p.muFrontScale ?? 1);
  const muR = mu * (p.muRearScale ?? 1);
  const kF = (k * p.aeroBalanceFront) / frontShare;
  const kR = (k * (1 - p.aeroBalanceFront)) / (1 - frontShare);
  const brakeEff = opts.balanceAware ? brakeEfficiency(p) : 1;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // Look a little ahead and behind: the tightest point nearby sets the speed.
    let curv = 0;
    for (let j = -6; j <= 6; j++) curv = Math.max(curv, Math.abs(track.curvature[track.wrap(i + j)]!));
    if (opts.balanceAware) {
      let lim = vTop;
      for (const [m, ka] of [
        [muF, kF],
        [muR, kR],
      ] as const) {
        const denom = curv - m * ka;
        if (denom > 0) lim = Math.min(lim, Math.sqrt((m * GRAVITY) / denom));
      }
      v[i] = lim;
    } else {
      const denom = curv - mu * k;
      v[i] = denom <= 0 ? vTop : Math.min(vTop, Math.sqrt((mu * GRAVITY) / denom));
    }
  }
  const brakeDecel = (sp: number) => brakeEff * 0.8 * mu * (GRAVITY + k * sp * sp) + dragK * sp * sp;
  const accel = (sp: number) =>
    Math.max(0, Math.min(p.powerW / (p.massKg * Math.max(sp, 5)), mu * GRAVITY * 0.55) - dragK * sp * sp);
  // Two passes each way so limits carry across the start/finish line.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const next = v[track.wrap(i + 1)]!;
      // Downhill braking zones (negative slope) need more room.
      const decel = Math.max(1, brakeDecel(next) + GRAVITY * track.slope[i]!);
      v[i] = Math.min(v[i]!, Math.sqrt(next * next + 2 * decel * ds));
    }
    for (let i = 0; i < n; i++) {
      const prev = v[track.wrap(i - 1)]!;
      const acc = Math.max(0, accel(prev) - GRAVITY * track.slope[i]!);
      v[i] = Math.min(v[i]!, Math.sqrt(prev * prev + 2 * acc * ds));
    }
  }
  return v;
}

export interface AutoDriverOptions {
  /** Share of the car's grip the driver dares to use (skill). */
  gripScale?: number;
  /** Lateral offset from the centreline to follow (m, positive = left). */
  lineOffset?: number;
  /** Garage test driver: drive to the balance-aware profile (see ProfileOptions). */
  balanceAware?: boolean;
}

/**
 * Simple AI driver: pure-pursuit steering on the centreline plus a speed controller
 * following the speed profile. Used for tests, rivals and the headless runner.
 */
export class AutoDriver {
  private profile: Float64Array;
  private readonly lineOffset: number;
  private readonly gripScale: number;
  private readonly profileOpts: ProfileOptions;
  /** Tyre grip the current profile was built for: the driver adapts to compound and wear. */
  private builtForGrip = 1;

  constructor(
    private readonly track: Track,
    private readonly params: CarParams = DEFAULT_CAR,
    opts: AutoDriverOptions = {},
  ) {
    this.gripScale = opts.gripScale ?? 0.9;
    this.profileOpts = { balanceAware: opts.balanceAware };
    this.profile = buildSpeedProfile(track, params, this.gripScale, this.profileOpts);
    this.lineOffset = opts.lineOffset ?? 0;
  }

  targetSpeedAt(s: number): number {
    return this.track.sampleArray(this.profile, s);
  }

  /** Steer along a line `lineOffset` metres left of the centreline, never faster than `speedCap`. */
  control(car: SimCar, opts: { lineOffset?: number; speedCap?: number } = {}): Controls {
    const grip = tyreGrip(car.tyres);
    if (Math.abs(grip - this.builtForGrip) > 0.004) {
      this.builtForGrip = grip;
      this.profile = buildSpeedProfile(this.track, this.params, this.gripScale * grip, this.profileOpts);
    }
    const st = car.state;
    const v = speedOf(st);
    const lookahead = Math.min(40, Math.max(8, 6 + 0.35 * v));
    const target = this.track.pointAt(car.pos.s + lookahead, opts.lineOffset ?? this.lineOffset);
    const dx = target.x - st.x;
    const dy = target.y - st.y;
    const ch = Math.cos(st.heading);
    const sh = Math.sin(st.heading);
    const lx = dx * ch + dy * sh;
    const ly = -dx * sh + dy * ch;
    const alpha = Math.atan2(ly, lx);
    const wheel = Math.atan((2 * this.params.wheelbaseM * Math.sin(alpha)) / lookahead);
    const steer = Math.max(-1, Math.min(1, wheel / maxWheelAngle(this.params, v)));

    // Respect the slowest point a short way ahead: covers steering and brake lag.
    let vTarget = opts.speedCap ?? Infinity;
    for (const ahead of [4, 4 + v * 0.15, 4 + v * 0.3]) vTarget = Math.min(vTarget, this.targetSpeedAt(car.pos.s + ahead));
    const err = vTarget - v;
    const throttle = err >= 0 ? Math.min(1, err * 0.6) : 0;
    const brake = err < 0 ? Math.min(1, -err * 0.35) : 0;
    return { throttle, brake, steer, drs: true };
  }
}

export interface RivalProfile {
  /** 0..1, how quick the driver is relative to the field. */
  pace: number;
  /** Shifts the whole field's pace (difficulty), added to the grip scale. Default 0. */
  difficulty?: number;
}

/** Grip share an AI driver dares to use for a given pace (0..1). */
export function gripScaleFor(pace: number, difficulty = 0): number {
  return 0.85 + 0.06 * Math.min(1, Math.max(0, pace)) + difficulty;
}

const LANE_RATE = 2.5; // m/s of sideways line change
const SAME_LANE = 2.4; // m: cars closer than this sideways are in each other's way

/**
 * AI rival: follows the racing line, sits behind slower cars without hitting them,
 * pulls out to pass, keeps room when alongside, and manages its battery.
 */
export class RivalDriver {
  private readonly auto: AutoDriver;
  private offset = 0;

  constructor(
    private readonly track: Track,
    params: CarParams = DEFAULT_CAR,
    profile: RivalProfile,
  ) {
    this.auto = new AutoDriver(track, params, { gripScale: gripScaleFor(profile.pace, profile.difficulty) });
  }

  /** The lateral offset the driver is currently aiming for (m, positive = left). */
  get lineOffset(): number {
    return this.offset;
  }

  control(car: SimCar, race: Race): Controls {
    const L = this.track.length;
    const room = this.track.halfWidth - 1.4;
    const v = speedOf(car.state);
    if (car.finished) return this.auto.control(car, { lineOffset: this.offset, speedCap: 45 });

    let ahead: SimCar | null = null;
    let aheadDs = Infinity;
    let target = 0;
    let speedCap = Infinity;
    for (const other of race.cars) {
      if (other === car || other.pit) continue; // cars in the pit lane are not in the way
      let ds = other.pos.s - car.pos.s;
      if (ds > L / 2) ds -= L;
      else if (ds <= -L / 2) ds += L;
      if (ds > 0 && ds < 80 && ds < aheadDs) {
        ahead = other;
        aheadDs = ds;
      }
    }

    if (ahead) {
      const vAhead = speedOf(ahead.state);
      const myPace = this.auto.targetSpeedAt(car.pos.s + aheadDs);
      // Pull out to pass when catching, or when the car ahead is off its pace.
      if (aheadDs < 45 && (v > vAhead + 1 || myPace > vAhead + 3)) {
        const side = ahead.pos.d >= 0 ? -1 : 1;
        target = side * room * 0.8;
      }
      if (Math.abs(ahead.pos.d - this.offset) < SAME_LANE && Math.abs(ahead.pos.d - car.pos.d) < SAME_LANE + 0.6) {
        // Same lane: follow at a safe distance instead of driving into the gearbox.
        const gap = aheadDs - 6;
        speedCap = vAhead + Math.max(-4, gap * 0.5 - 1);
      }
    }
    // Leave a car's width to anyone alongside.
    for (const other of race.cars) {
      if (other === car || other.pit) continue; // cars in the pit lane are not in the way
      let ds = other.pos.s - car.pos.s;
      if (ds > L / 2) ds -= L;
      else if (ds <= -L / 2) ds += L;
      if (Math.abs(ds) < 7 && Math.abs(other.pos.d - target) < SAME_LANE + 0.4) {
        target = other.pos.d > car.pos.d ? other.pos.d - (SAME_LANE + 0.5) : other.pos.d + (SAME_LANE + 0.5);
      }
    }
    target = Math.max(-room, Math.min(room, target));
    const step = LANE_RATE * SIM_DT;
    this.offset += Math.max(-step, Math.min(step, target - this.offset));

    const store = car.energy.storeJ / ENERGY.storeJ;
    const attacking = car.interval !== null && car.interval < 1.2;
    let ersMode: EnergyMode = 'balanced';
    if (store < 0.15) ersMode = 'harvest';
    else if (attacking && store > 0.3) ersMode = 'deploy';
    const c = this.auto.control(car, { lineOffset: this.offset, speedCap });
    return { ...c, ersMode, overtake: attacking };
  }
}
