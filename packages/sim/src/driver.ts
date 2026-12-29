import { DEFAULT_CAR, GRAVITY, maxWheelAngle, speedOf, type CarParams, type Controls } from './car';
import type { SimCar } from './race';
import type { Track } from './track';

/**
 * Maximum speed at every centreline point: cornering limit from curvature (including
 * downforce), then braking and acceleration limits propagated around the lap.
 */
export function buildSpeedProfile(track: Track, p: CarParams = DEFAULT_CAR, gripScale = 0.9): Float64Array {
  const n = track.n;
  const ds = track.step;
  const mu = p.mu * gripScale;
  const k = (0.5 * p.airDensity * p.clA) / p.massKg; // downforce per v^2 per kg
  const dragK = (0.5 * p.airDensity * p.cdA) / p.massKg;
  const vTop = 100;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // Look a little ahead and behind: the tightest point nearby sets the speed.
    let curv = 0;
    for (let j = -6; j <= 6; j++) curv = Math.max(curv, Math.abs(track.curvature[track.wrap(i + j)]!));
    const denom = curv - mu * k;
    v[i] = denom <= 0 ? vTop : Math.min(vTop, Math.sqrt((mu * GRAVITY) / denom));
  }
  const brakeDecel = (sp: number) => 0.8 * mu * (GRAVITY + k * sp * sp) + dragK * sp * sp;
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
}

/**
 * Simple AI driver: pure-pursuit steering on the centreline plus a speed controller
 * following the speed profile. Used for tests, rivals and the headless runner.
 */
export class AutoDriver {
  private readonly profile: Float64Array;
  private readonly lineOffset: number;

  constructor(
    private readonly track: Track,
    private readonly params: CarParams = DEFAULT_CAR,
    opts: AutoDriverOptions = {},
  ) {
    this.profile = buildSpeedProfile(track, params, opts.gripScale ?? 0.9);
    this.lineOffset = opts.lineOffset ?? 0;
  }

  targetSpeedAt(s: number): number {
    return this.track.sampleArray(this.profile, s);
  }

  control(car: SimCar): Controls {
    const st = car.state;
    const v = speedOf(st);
    const lookahead = Math.min(40, Math.max(8, 6 + 0.35 * v));
    const target = this.track.pointAt(car.pos.s + lookahead, this.lineOffset);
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
    let vTarget = Infinity;
    for (const ahead of [4, 4 + v * 0.15, 4 + v * 0.3]) vTarget = Math.min(vTarget, this.targetSpeedAt(car.pos.s + ahead));
    const err = vTarget - v;
    const throttle = err >= 0 ? Math.min(1, err * 0.6) : 0;
    const brake = err < 0 ? Math.min(1, -err * 0.35) : 0;
    return { throttle, brake, steer, drs: true };
  }
}
