import type { Track } from '@undercut/sim';

/**
 * Corner-by-corner coaching maths (the Driving Coach's tools). Pure: the game records the
 * player's own telemetry (always known to the crew) and this compares it with the reference
 * lap, the car's limit speed at every point of the lap (buildSpeedProfile).
 */

export type CornerKind = 'slow' | 'medium' | 'fast';

export interface CornerZone {
  /** "Turn 1", the first corner of the braking zone (a chicane counts as one zone). */
  name: string;
  /** Where to start looking for the driver's brake point, apex and end of the exit (m). */
  entryS: number;
  apexS: number;
  exitS: number;
  /** Reference: where the limit lap starts braking, its apex speed and its exit speed. */
  refBrakeS: number;
  refMinKph: number;
  refExitKph: number;
  refTimeS: number;
  kind: CornerKind;
}

const KPH = 3.6;
/** A corner only needs coaching if the limit lap slows by at least this much for it. */
const MIN_DROP_MS = 4;
const SEARCH_BEFORE_M = 150;

const kindOf = (kph: number): CornerKind => (kph < 120 ? 'slow' : kph < 200 ? 'medium' : 'fast');

/** Speed noise inside a corner (m/s) that does not end a braking or acceleration phase. */
const NOISE_MS = 0.6;

/**
 * Walk from the apex (backward for the braking zone, forward for the exit) while the speed keeps
 * rising; returns the fastest point reached, the brake point or the end of the exit.
 */
function climb(profile: ArrayLike<number>, apex: number, dir: 1 | -1, maxSteps: number, w: (i: number) => number) {
  let best = apex;
  let i = apex;
  for (let k = 0; k < maxSteps; k++) {
    const next = w(i + dir);
    if (profile[next]! < profile[best]! - NOISE_MS) break;
    i = next;
    if (profile[i]! > profile[best]!) best = i;
  }
  return best;
}

/** Distance from a to b going forward round the lap. */
export const ahead = (a: number, b: number, L: number) => (((b - a) % L) + L) % L;

/**
 * The braking zones worth coaching, in lap order. `profile` is the reference speed (m/s)
 * at every centreline point.
 */
export function cornerZones(track: Track, profile: ArrayLike<number>): CornerZone[] {
  const n = track.n;
  const step = track.step;
  const w = (i: number) => track.wrap(i);
  const raw: { name: string; start: number; apex: number; exit: number }[] = [];
  for (const c of [...track.data.corners].sort((a, b) => a.s - b.s)) {
    const centre = Math.round(c.s / step);
    let apex = centre;
    for (let j = -30; j <= 30; j++) if (profile[w(centre + j)]! < profile[w(apex)]!) apex = w(centre + j);
    const start = climb(profile, apex, -1, 300, w);
    if (profile[start]! - profile[apex]! < MIN_DROP_MS) continue;
    const exit = climb(profile, apex, 1, 125, w);
    raw.push({ name: `Turn ${c.number}${c.letter}`, start, apex, exit });
  }
  // A chicane is one braking zone: merge zones that share their braking or overlap.
  const merged: typeof raw = [];
  for (const z of raw) {
    const last = merged[merged.length - 1];
    if (last && (z.start === last.start || ahead(last.start, z.start, n) < ahead(last.start, last.exit, n))) {
      if (profile[z.apex]! < profile[last.apex]!) last.apex = z.apex;
      if (ahead(last.start, z.exit, n) > ahead(last.start, last.exit, n)) last.exit = z.exit;
      continue;
    }
    merged.push({ ...z });
  }
  return merged.map((z, i) => {
    const prev = merged[(i - 1 + merged.length) % merged.length]!;
    // Look for the brake point a little before the reference one, but not inside the last corner.
    const room = merged.length > 1 ? ahead(prev.exit, z.start, n) : n;
    const entry = w(z.start - Math.min(Math.round(SEARCH_BEFORE_M / step), room));
    let refTimeS = 0;
    for (let k = entry; k !== z.exit; k = w(k + 1)) refTimeS += step / Math.max(1, profile[k]!);
    return {
      name: z.name,
      entryS: entry * step,
      apexS: z.apex * step,
      exitS: z.exit * step,
      refBrakeS: z.start * step,
      refMinKph: profile[z.apex]! * KPH,
      refExitKph: profile[z.exit]! * KPH,
      refTimeS,
      kind: kindOf(profile[z.apex]! * KPH),
    };
  });
}

/** One lap of the player's own telemetry, sampled at every centreline point. */
export interface LapTrace {
  lap: number;
  /** Lap time (s); valid = no track limits, no pit stop. */
  timeS: number;
  valid: boolean;
  step: number;
  /** Seconds since the lap started, speed (m/s), throttle and brake (0..1), per point. */
  t: Float32Array;
  speed: Float32Array;
  throttle: Float32Array;
  brake: Float32Array;
}

export interface CornerDelta {
  corner: string;
  kind: CornerKind;
  /** Time lost to the reference lap through the zone (s); negative = faster. */
  lossS: number;
  /** Metres the driver braked before the reference point (positive = too early); null = no braking. */
  brakeEarlyM: number | null;
  /** Apex and exit speed compared with the reference (km/h; negative = slower). */
  minSpeedDeltaKph: number;
  exitSpeedDeltaKph: number;
}

/** Brake pedal above this counts as braking (the AI brakes gently, a keyboard brakes at 1). */
const BRAKE_ON = 0.1;

/** corner_delta for every zone of one lap. */
export function cornerDeltas(lap: LapTrace, zones: readonly CornerZone[], lengthM: number): CornerDelta[] {
  const n = lap.t.length;
  const idx = (s: number) => Math.round(s / lap.step) % n;
  return zones.map((z) => {
    const a = idx(z.entryS);
    const apex = idx(z.apexS);
    const b = idx(z.exitS);
    let t = lap.t[b]! - lap.t[a]!;
    if (t < 0) t += lap.timeS; // the zone crosses the finish line
    let brakeAt: number | null = null;
    let minV = Infinity;
    for (let k = a; ; k = (k + 1) % n) {
      if (brakeAt === null && lap.brake[k]! >= BRAKE_ON && ahead(k, apex, n) <= ahead(a, apex, n)) brakeAt = k;
      if (ahead(a, k, n) <= ahead(a, b, n)) minV = Math.min(minV, lap.speed[k]!);
      if (k === b) break;
    }
    // Braked after the apex (or not at all): that's no braking for this corner.
    const brakeS = brakeAt === null || ahead(a, brakeAt, n) > ahead(a, apex, n) ? null : brakeAt * lap.step;
    const brakeEarlyM = brakeS === null ? null : signedAhead(brakeS, z.refBrakeS, lengthM);
    return {
      corner: z.name,
      kind: z.kind,
      lossS: round(t - z.refTimeS, 2),
      brakeEarlyM: brakeEarlyM === null ? null : Math.round(brakeEarlyM),
      minSpeedDeltaKph: Math.round(minV * KPH - z.refMinKph),
      exitSpeedDeltaKph: Math.round(lap.speed[b]! * KPH - z.refExitKph),
    };
  });
}

/** b - a round the lap, in (-L/2, L/2]. */
function signedAhead(a: number, b: number, L: number) {
  const d = ahead(a, b, L);
  return d > L / 2 ? d - L : d;
}
const round = (x: number, dp: number) => Math.round(x * 10 ** dp) / 10 ** dp;

export interface CoachTip {
  corner: string;
  /** What to change: brake later/earlier, carry more speed, power earlier. */
  fix: 'brake_later' | 'brake_earlier' | 'carry_speed' | 'early_power';
  /** Metres for brake fixes, km/h otherwise. */
  amount: number;
  lossS: number;
  text: string;
}

/** Below this a corner is close enough to the reference: no tip. */
export const TIP_MIN_LOSS_S = 0.12;

/** Is there a fresh, clean lap worth coaching on? (The view's own last lap, not an older one.) */
export function coachingDue(v: { lap: number; inPit: boolean; coaching?: { lap: number; valid: boolean; corners: { lossS: number }[] } | null }): boolean {
  const c = v.coaching;
  return Boolean(c && c.valid && c.lap === v.lap - 1 && !v.inPit && c.corners.some((x) => x.lossS >= TIP_MIN_LOSS_S));
}

/** The rule-based coach: the single change that gains the most, as a radio line. */
export function coachTip(deltas: readonly CornerDelta[]): CoachTip | null {
  const worst = [...deltas].sort((a, b) => b.lossS - a.lossS)[0];
  if (!worst || worst.lossS < TIP_MIN_LOSS_S) return null;
  const c = worst.corner;
  const r5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);
  if (worst.brakeEarlyM !== null && worst.brakeEarlyM >= 10) {
    const m = r5(worst.brakeEarlyM * 0.6); // ask for part of it: braking right on the limit spins cars
    return { corner: c, fix: 'brake_later', amount: m, lossS: worst.lossS, text: `Brake ${m} metres later into ${c}.` };
  }
  if (worst.brakeEarlyM !== null && worst.brakeEarlyM <= -10 && worst.minSpeedDeltaKph < -5) {
    const m = r5(-worst.brakeEarlyM * 0.5);
    return { corner: c, fix: 'brake_earlier', amount: m, lossS: worst.lossS, text: `Brake ${m} metres earlier into ${c}, you're running deep.` };
  }
  if (worst.minSpeedDeltaKph <= -6) {
    const k = r5(-worst.minSpeedDeltaKph * 0.6);
    return { corner: c, fix: 'carry_speed', amount: k, lossS: worst.lossS, text: `Carry ${k} km/h more through ${c}, the grip is there.` };
  }
  const k = Math.max(0, -worst.exitSpeedDeltaKph);
  return { corner: c, fix: 'early_power', amount: k, lossS: worst.lossS, text: `Power on earlier out of ${c}.` };
}
