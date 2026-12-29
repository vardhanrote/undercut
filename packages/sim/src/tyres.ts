/**
 * Tyre model: three dry compounds. Wear grows with distance and with how hard the
 * tyre is worked (share of grip used), grip fades gently, then drops off a cliff.
 * Tuned for game feel and strategy, roughly shaped like real stint data.
 */

export type Compound = 'soft' | 'medium' | 'hard';
export const COMPOUND_IDS: readonly Compound[] = ['soft', 'medium', 'hard'];

export interface CompoundSpec {
  /** Grip multiplier on a new tyre (applied to the car's mu). */
  peakGrip: number;
  /** Wear rate relative to the medium. */
  wearRate: number;
  /** Wear (0..1) at which the cliff starts. */
  cliff: number;
  /** Nominal stint length in laps of about 5 km at full wear scale. */
  stintLaps: number;
}

export const COMPOUNDS: Record<Compound, CompoundSpec> = {
  soft: { peakGrip: 1.035, wearRate: 1.7, cliff: 0.7, stintLaps: 15 },
  medium: { peakGrip: 1.0, wearRate: 1.0, cliff: 0.75, stintLaps: 25 },
  hard: { peakGrip: 0.97, wearRate: 0.6, cliff: 0.8, stintLaps: 40 },
};

/** Wear per metre on a medium at grip use 0 (the constant term) is BASE * 0.35. */
const BASE_WEAR_PER_M = 9.8e-6;
const FADE = 0.06;
const CLIFF_DROP = 0.12;

export interface TyreState {
  compound: Compound;
  /** 0 = new, 1 = worn out. */
  wear: number;
  /** Distance on this set (m). */
  distance: number;
}

export function createTyres(compound: Compound): TyreState {
  return { compound, wear: 0, distance: 0 };
}

/** Grip multiplier for the current wear. */
export function tyreGrip(t: TyreState): number {
  const c = COMPOUNDS[t.compound];
  const w = Math.min(1, Math.max(0, t.wear));
  let g = 1 - FADE * w;
  if (w > c.cliff) g -= (CLIFF_DROP * (w - c.cliff)) / (1 - c.cliff);
  return c.peakGrip * g;
}

/** Add wear for `metres` driven with the given grip use on each axle. Mutates. */
export function wearTyres(t: TyreState, gripUseFront: number, gripUseRear: number, metres: number, wearScale = 1): void {
  if (metres <= 0) return;
  const use = Math.min(1.3, (gripUseFront + gripUseRear) / 2);
  const rate = BASE_WEAR_PER_M * COMPOUNDS[t.compound].wearRate * (0.35 + use * use);
  t.wear = Math.min(1, t.wear + rate * metres * wearScale);
  t.distance += metres;
}
