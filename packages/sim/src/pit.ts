/**
 * Pit lane: a lane beside the main straight that spans the finish line, on the inside
 * of the lap. Its length is chosen so a stop costs the circuit's real pit loss.
 * Cars in it move kinematically (no physics, no contact) at the speed limit.
 */
import type { Compound } from './tyres';
import type { Track } from './track';

/** 80 km/h. */
export const PIT_SPEED_MS = 80 / 3.6;
/** Time stationary in the box while the tyres are changed (s). */
export const PIT_STOP_S = 2.4;
/** Length of the entry and exit ramps between the track and the lane (m). */
export const PIT_RAMP_M = 90;
/** Exit ramp acceleration (m/s^2). */
const EXIT_ACCEL = 8;
/** Extra time a car loses after rejoining while it gets back up to racing speed (s). */
const REJOIN_PENALTY_S = 1.4;
/** Spacing between the teams' boxes along the lane (m). */
const BOX_SPACING_M = 18;
/** Distance over which a car swings between the fast lane and its box (m). */
const BOX_SWING_M = 30;
const DEFAULT_LOSS_S = 24;

export interface PitLane {
  /** Distance where the entry ramp leaves the track (before the line). */
  entry: number;
  /** Distance where the exit ramp rejoins the track (after the line). */
  exit: number;
  /** Lane length from entry to exit (m). */
  length: number;
  /** +1 = left of the track (positive d), -1 = right. */
  side: 1 | -1;
  /** Lateral distance of the fast lane's centre from the centreline (m). */
  offset: number;
  /** Lateral distance of the boxes (the working lane in front of the garages). */
  boxOffset: number;
  /** Time a stop costs compared with driving past (s): the circuit's real figure. */
  lossS: number;
  /** Distance along the lane of the first box. */
  firstBox: number;
}

export type PitPhase = 'entry' | 'lane' | 'stop' | 'exit';

export interface PitState {
  phase: PitPhase;
  /** Distance travelled along the lane from the entry (m). */
  along: number;
  speed: number;
  /** Where along the lane this car stops. */
  boxAlong: number;
  stopLeft: number;
  compound: Compound;
  /** Speed and lateral offset when the car left the track, for the entry ramp. */
  entrySpeed: number;
  entryD: number;
}

const cache = new WeakMap<Track, PitLane>();

/** The pit lane of a track, sized from its pit loss. */
export function pitLane(track: Track): PitLane {
  const hit = cache.get(track);
  if (hit) return hit;
  const L = track.length;
  const lossS = Number(track.data.pitLossS?.normal ?? DEFAULT_LOSS_S) || DEFAULT_LOSS_S;

  // Inside of the lap: the left for a counter-clockwise circuit (positive signed area).
  let area = 0;
  for (let i = 0; i < track.n; i++) {
    const j = track.wrap(i + 1);
    area += track.x[i]! * track.y[j]! - track.x[j]! * track.y[i]!;
  }
  const side: 1 | -1 = area > 0 ? 1 : -1;

  const ref = track.data.reference;
  const refSpeed = (s: number) => {
    const i = Math.floor(track.wrapS(s) / ref.stepM) % ref.speedKph.length;
    return ref.speedKph[i]! / 3.6;
  };

  // Solve for the length whose time cost matches the real loss. The racing speed along
  // the lane depends on where it lies, so iterate a few times.
  const R = PIT_RAMP_M;
  const vp = PIT_SPEED_MS;
  let length = 600;
  for (let k = 0; k < 6; k++) {
    const entry = L - 0.6 * length;
    let sum = 0;
    let count = 0;
    for (let s = entry; s < entry + length; s += 10, count++) sum += 1 / Math.max(20, refSpeed(s));
    const invRef = sum / count; // mean pace (s/m) at racing speed
    const vRef = 1 / invRef;
    const vExit = Math.sqrt(vp * vp + 2 * EXIT_ACCEL * R);
    // Time in the lane minus time at racing speed: ramps at their mean speed, the rest at the limit.
    const ramps = (2 * R) / (vRef + vp) + (2 * R) / (vp + vExit);
    const fixed = ramps - (2 * R) / vp + PIT_STOP_S + REJOIN_PENALTY_S;
    length = (lossS - fixed) / (1 / vp - invRef);
    length = Math.min(950, Math.max(320, length));
  }
  const entry = track.wrapS(L - 0.6 * length);
  const lane: PitLane = {
    entry,
    exit: track.wrapS(entry + length),
    length,
    side,
    offset: track.halfWidth + 4.4,
    boxOffset: track.halfWidth + 10,
    lossS,
    firstBox: R + 60,
  };
  cache.set(track, lane);
  return lane;
}

export function boxAlong(lane: PitLane, carId: number): number {
  return Math.min(lane.firstBox + (carId % 10) * BOX_SPACING_M, lane.length - PIT_RAMP_M - 20);
}

/** Smooth 0..1 ease. */
function ease(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}

/**
 * Advance a car through the lane by dt. Returns the lateral offset to place it at, and
 * whether the tyres were changed or the car left the lane this step.
 */
export function stepPit(lane: PitLane, p: PitState, dt: number): { d: number; changed: boolean; done: boolean } {
  const R = PIT_RAMP_M;
  let changed = false;
  if (p.phase === 'stop') {
    p.speed = 0;
    p.stopLeft -= dt;
    if (p.stopLeft <= 0) {
      p.phase = 'lane';
      changed = true;
    }
  } else {
    if (p.phase === 'entry') {
      p.speed = p.entrySpeed + (PIT_SPEED_MS - p.entrySpeed) * ease(p.along / R);
    } else if (p.phase === 'exit') {
      p.speed = Math.min(p.speed + EXIT_ACCEL * dt, 90);
    } else {
      p.speed = PIT_SPEED_MS;
    }
    const before = p.along;
    p.along += p.speed * dt;
    if (p.phase === 'entry' && p.along >= R) {
      p.phase = 'lane';
      p.speed = PIT_SPEED_MS;
    }
    if (p.phase === 'lane' && before < p.boxAlong && p.along >= p.boxAlong && p.stopLeft > 0) {
      p.along = p.boxAlong;
      p.phase = 'stop';
      p.speed = 0;
    }
    if (p.phase === 'lane' && p.along >= lane.length - R) p.phase = 'exit';
  }
  // Fast lane, swinging into the working lane for the box.
  const toBox = ease(1 - Math.abs(p.along - p.boxAlong) / BOX_SWING_M);
  const lanD = lane.side * (lane.offset + (lane.boxOffset - lane.offset) * toBox);
  const rejoinD = lane.side * (lane.offset - 4.4 - 1.5); // just inside the track edge
  let d = lanD;
  if (p.along < R) d = p.entryD + (lanD - p.entryD) * ease(p.along / R);
  else if (p.along > lane.length - R) d = lanD + (rejoinD - lanD) * ease((p.along - (lane.length - R)) / R);
  return { d, changed, done: p.along >= lane.length };
}
