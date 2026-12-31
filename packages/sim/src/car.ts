import type { Compound } from './tyres';
import type { EnergyMode } from './energy';

/**
 * Single-seater vehicle model: dynamic bicycle model with a simplified Pacejka tyre,
 * friction circles per axle, aerodynamic downforce/drag, a power-limited drivetrain
 * and grade resistance from real track elevation. Tuned for feel, not lab realism.
 */

export const GRAVITY = 9.81;

export interface CarParams {
  massKg: number;
  wheelbaseM: number;
  /** Distance from the centre of gravity to the front axle. */
  cgToFrontM: number;
  yawInertia: number;
  /** Peak tyre friction coefficient on track. */
  mu: number;
  tyreB: number;
  tyreC: number;
  /** Downforce coefficient x frontal area (m^2). */
  clA: number;
  /** Drag coefficient x frontal area (m^2). */
  cdA: number;
  /** Share of downforce on the front axle. */
  aeroBalanceFront: number;
  /** Drag reduction factor when DRS is open (multiplies cdA). */
  drsDragFactor: number;
  airDensity: number;
  rollingCoef: number;
  /** Combined engine + electric power (W). 2026-style split is about 50/50. */
  powerW: number;
  maxDriveForceN: number;
  maxBrakeForceN: number;
  brakeBiasFront: number;
  /** Max road-wheel angle at walking pace (rad); reduced with speed. */
  maxSteerRad: number;
  /** Speed (m/s) at which the steering range has halved. */
  steerSpeedRefMs: number;
  /** How fast the steering input follows the target (units/s, input range is -1..1). */
  steerRate: number;
  /** Speed at the rev limiter in each gear (km/h). Gears are cosmetic + used for audio. */
  gearTopKph: number[];
  revLimit: number;
  idleRpm: number;
  widthM: number;
  /** Driving assists: keep each axle inside its grip so full-on keyboard inputs don't spin or lock the car. */
  tractionControl: boolean;
  abs: boolean;
  /** Setup sheet (garage): grip multiplier per axle from the anti-roll bars. Default 1. */
  muFrontScale?: number;
  muRearScale?: number;
  /** Setup sheet (garage): tyre wear multiplier from tyre pressure. Default 1. */
  wearFactor?: number;
}

export const DEFAULT_CAR: CarParams = {
  massKg: 800,
  wheelbaseM: 3.6,
  cgToFrontM: 1.98,
  yawInertia: 2000,
  mu: 1.7,
  tyreB: 18,
  tyreC: 1.5,
  clA: 4.2,
  cdA: 1.25,
  aeroBalanceFront: 0.42,
  drsDragFactor: 0.82,
  airDensity: 1.2,
  rollingCoef: 0.012,
  powerW: 720_000,
  maxDriveForceN: 15_000,
  maxBrakeForceN: 60_000,
  brakeBiasFront: 0.56,
  maxSteerRad: 0.35,
  steerSpeedRefMs: 25,
  steerRate: 3.0,
  gearTopKph: [95, 130, 165, 200, 238, 275, 312, 352],
  revLimit: 12_000,
  idleRpm: 4_000,
  widthM: 1.9,
  tractionControl: true,
  abs: true,
};

export interface Controls {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1..1, positive = steer left. */
  steer: number;
  /** Request DRS (only opens inside a DRS zone). */
  drs?: boolean;
  /** Switch the energy mode. */
  ersMode?: EnergyMode;
  /** Request overtake mode (granted within a second of the car ahead). */
  overtake?: boolean;
  /** Box at the next pit entry for this compound. */
  box?: Compound;
}

export const NO_INPUT: Controls = { throttle: 0, brake: 0, steer: 0 };

export interface CarState {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Body-frame velocity: forward and leftward (m/s). */
  vx: number;
  vy: number;
  yawRate: number;
  /** Smoothed steering input, -1..1. */
  steer: number;
  wheelAngle: number;
  throttle: number;
  brake: number;
  drsOpen: boolean;
  gear: number;
  rpm: number;
  /** Longitudinal and lateral acceleration (m/s^2) for HUD and g-meter. */
  accelLong: number;
  accelLat: number;
  /** Tyre usage 0..1+ (share of available grip), front and rear. */
  gripUseFront: number;
  gripUseRear: number;
  /** Drive and brake force applied at the wheels in the last step (N), for the energy model. */
  driveForce: number;
  brakeForce: number;
}

export interface Surface {
  mu: number;
  /** Extra resistance (N), e.g. grass. */
  extraDragN: number;
  /** Rise per metre travelled forwards (positive = uphill). */
  grade: number;
  drsAllowed: boolean;
  /** Power available this step (W); defaults to the car's powerW. Set by the energy model. */
  powerW?: number;
  /** Multiplies drag, e.g. below 1 in another car's slipstream. */
  dragScale?: number;
}

export function createCarState(x: number, y: number, z: number, heading: number): CarState {
  return {
    x,
    y,
    z,
    heading,
    vx: 0,
    vy: 0,
    yawRate: 0,
    steer: 0,
    wheelAngle: 0,
    throttle: 0,
    brake: 0,
    drsOpen: false,
    gear: 1,
    rpm: DEFAULT_CAR.idleRpm,
    accelLong: 0,
    accelLat: 0,
    gripUseFront: 0,
    gripUseRear: 0,
    driveForce: 0,
    brakeForce: 0,
  };
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function speedOf(s: CarState): number {
  return Math.hypot(s.vx, s.vy);
}

/** Steering range shrinks with speed so keyboard input stays controllable. */
export function maxWheelAngle(p: CarParams, speed: number): number {
  const r = speed / p.steerSpeedRefMs;
  return p.maxSteerRad / (1 + r * r);
}

function frictionCircle(fx: number, fy: number, limit: number): [number, number, number] {
  const mag = Math.hypot(fx, fy);
  if (mag <= limit || mag === 0) return [fx, fy, limit > 0 ? mag / limit : 0];
  const k = limit / mag;
  return [fx * k, fy * k, mag / limit];
}

function updateGear(p: CarParams, s: CarState) {
  const kph = Math.max(0, s.vx) * 3.6;
  const top = p.gearTopKph;
  let g = s.gear;
  const rpmIn = (gear: number) => (kph / top[gear - 1]!) * p.revLimit;
  if (rpmIn(g) > p.revLimit * 0.97 && g < top.length) g++;
  else if (g > 1 && rpmIn(g - 1) < p.revLimit * 0.8) g--;
  s.gear = g;
  s.rpm = clamp(rpmIn(g), p.idleRpm, p.revLimit);
}

/** Advance one car by dt seconds. Mutates state. */
export function stepCar(p: CarParams, s: CarState, c: Controls, surf: Surface, dt: number): void {
  const target = clamp(c.steer, -1, 1);
  const ds = clamp(target - s.steer, -p.steerRate * dt, p.steerRate * dt);
  s.steer += ds;
  s.throttle = clamp(c.throttle, 0, 1);
  s.brake = clamp(c.brake, 0, 1);
  // DRS: opens on request inside a zone, closes on braking or leaving the zone.
  s.drsOpen = Boolean(c.drs) && surf.drsAllowed && s.brake < 0.05;

  const vx = s.vx;
  const vy = s.vy;
  const r = s.yawRate;
  const speed = Math.hypot(vx, vy);
  const delta = s.steer * maxWheelAngle(p, speed);
  s.wheelAngle = delta;

  const L = p.wheelbaseM;
  const a = p.cgToFrontM;
  const b = L - a;
  const m = p.massKg;
  const q = 0.5 * p.airDensity * vx * vx;
  const downforce = q * p.clA * (s.drsOpen ? 0.85 : 1);
  const drag = q * p.cdA * (s.drsOpen ? p.drsDragFactor : 1) * (surf.dragScale ?? 1);
  const fzF = (m * GRAVITY * b) / L + downforce * p.aeroBalanceFront;
  const fzR = (m * GRAVITY * a) / L + downforce * (1 - p.aeroBalanceFront);
  const mu = surf.mu;
  const muF = mu * (p.muFrontScale ?? 1);
  const muR = mu * (p.muRearScale ?? 1);

  // Tyre slip angles; forward speed floored so the model stays stable near standstill.
  const vxs = Math.max(Math.abs(vx), 3);
  const alphaF = Math.atan2(vy + a * r, vxs) - delta;
  const alphaR = Math.atan2(vy - b * r, vxs);
  let fyF = -muF * fzF * Math.sin(p.tyreC * Math.atan(p.tyreB * alphaF));
  let fyR = -muR * fzR * Math.sin(p.tyreC * Math.atan(p.tyreB * alphaR));

  // Grip left on each axle after the cornering force (used by the assists).
  const spareF = Math.sqrt(Math.max(0, (0.97 * muF * fzF) ** 2 - fyF * fyF));
  const spareR = Math.sqrt(Math.max(0, (0.97 * muR * fzR) ** 2 - fyR * fyR));
  let drive = s.throttle * Math.min((surf.powerW ?? p.powerW) / Math.max(speed, 1), p.maxDriveForceN);
  if (p.tractionControl) drive = Math.min(drive, spareR);
  const brake = vx > 0.1 ? s.brake * p.maxBrakeForceN : 0;
  let brakeF = brake * p.brakeBiasFront;
  let brakeR = brake * (1 - p.brakeBiasFront);
  if (p.abs) {
    brakeF = Math.min(brakeF, spareF);
    brakeR = Math.min(brakeR, spareR);
  }
  let fxF = -brakeF;
  let fxR = drive - brakeR;
  let useF: number;
  let useR: number;
  [fxF, fyF, useF] = frictionCircle(fxF, fyF, muF * fzF);
  [fxR, fyR, useR] = frictionCircle(fxR, fyR, muR * fzR);
  s.driveForce = Math.max(0, fxR + brakeR);
  s.brakeForce = brakeF + brakeR;
  s.gripUseFront = useF;
  s.gripUseRear = useR;

  const moving = vx > 0.05 ? 1 : 0;
  const rolling = (p.rollingCoef * (fzF + fzR) + surf.extraDragN) * moving;
  const gradeForce = m * GRAVITY * surf.grade;
  const cosD = Math.cos(delta);
  const sinD = Math.sin(delta);
  const fx = fxR + fxF * cosD - fyF * sinD - drag - rolling - gradeForce;
  const fy = fyR + fyF * cosD + fxF * sinD;
  const mz = a * (fyF * cosD + fxF * sinD) - b * fyR;

  let nvx = vx + (fx / m + vy * r) * dt;
  let nvy = vy + (fy / m - vx * r) * dt;
  let nr = r + (mz / p.yawInertia) * dt;

  // Blend to a kinematic model below ~4 m/s so the car can turn at parking speed without spinning.
  const k = clamp(nvx / 4, 0, 1);
  nr = k * nr + (1 - k) * ((nvx * Math.tan(delta)) / L);
  nvy *= k;
  if (nvx < 0) nvx = 0; // no reverse gear yet

  s.accelLong = (nvx - vx) / dt;
  s.accelLat = nvx * nr;
  s.vx = nvx;
  s.vy = nvy;
  s.yawRate = nr;
  s.heading += nr * dt;
  const ch = Math.cos(s.heading);
  const sh = Math.sin(s.heading);
  s.x += (nvx * ch - nvy * sh) * dt;
  s.y += (nvx * sh + nvy * ch) * dt;
  updateGear(p, s);
}
