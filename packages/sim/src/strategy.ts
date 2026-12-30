/**
 * Race strategy model: lap time from tyre grip, expected wear per lap, and a ranking of
 * no-stop, one-stop and two-stop plans for the laps that remain. Pure and fast, so the
 * Strategist agent and the AI rivals' pit walls can both call it every lap.
 */
import { COMPOUND_IDS, COMPOUNDS, createTyres, tyreGrip, type Compound } from './tyres';

/** Lap time scales with grip^-k; k fitted to the tyre-aware AI at Monza (see strategy.test.ts). */
export const LAP_GRIP_EXPONENT = 0.54;
/** Average share of grip used over a lap, for wear forecasts (fitted to measured wear). */
const TYPICAL_WEAR_PER_M = 5.2e-6;

/** Lap time on tyres of the given grip, for a car that laps in `baseLapS` on new mediums. */
export function lapTimeOnGrip(baseLapS: number, grip: number): number {
  return baseLapS * Math.pow(Math.max(0.3, grip), -LAP_GRIP_EXPONENT);
}

/** Expected wear added per lap (0..1 scale) on a compound. */
export function expectedWearPerLap(compound: Compound, lapLengthM: number, wearScale: number): number {
  return TYPICAL_WEAR_PER_M * COMPOUNDS[compound].wearRate * lapLengthM * wearScale;
}

export interface PlannedStop {
  /** Box at the end of this lap, counted from now: 1 = at the end of the current lap. */
  afterLap: number;
  compound: Compound;
}

export interface StrategyInput {
  /** Laps still to run, including the current one. */
  lapsLeft: number;
  compound: Compound;
  /** Wear of the current set at the start of the current lap. */
  wear: number;
  wearPerLap: Record<Compound, number>;
  /** The car's lap time on new mediums. */
  baseLapS: number;
  pitLossS: number;
  /** Compounds available for new sets (default: all). */
  allowed?: readonly Compound[];
}

export interface StrategyOption {
  stops: PlannedStop[];
  timeS: number;
  /** Seconds slower than the best option. */
  deltaS: number;
  /** Short description, e.g. "Box lap 3 for hards" or "No stop". */
  label: string;
}

function gripAt(compound: Compound, wear: number): number {
  const t = createTyres(compound);
  t.wear = Math.min(1, wear);
  return tyreGrip(t);
}

/** Time to run the remaining laps with these stops (s). */
export function raceTime(input: StrategyInput, stops: readonly PlannedStop[]): number {
  let compound = input.compound;
  let wear = input.wear;
  let total = 0;
  const byLap = new Map(stops.map((s) => [s.afterLap, s.compound]));
  for (let lap = 1; lap <= input.lapsLeft; lap++) {
    const w = input.wearPerLap[compound];
    total += lapTimeOnGrip(input.baseLapS, gripAt(compound, wear + w / 2));
    wear += w;
    const next = byLap.get(lap);
    if (next && lap < input.lapsLeft) {
      total += input.pitLossS;
      compound = next;
      wear = 0;
    }
  }
  return total;
}

const NAME: Record<Compound, string> = { soft: 'softs', medium: 'mediums', hard: 'hards' };

function describe(stops: readonly PlannedStop[]): string {
  if (stops.length === 0) return 'No stop';
  return stops.map((s) => `Box in ${s.afterLap} for ${NAME[s.compound]}`).join(', then ');
}

/** Every plan with up to `maxStops` stops, fastest first. */
export function rankStrategies(input: StrategyInput, maxStops = 2): StrategyOption[] {
  const allowed = input.allowed ?? COMPOUND_IDS;
  const n = input.lapsLeft;
  const plans: PlannedStop[][] = [[]];
  if (maxStops >= 1)
    for (let a = 1; a < n; a++)
      for (const c of allowed) {
        plans.push([{ afterLap: a, compound: c }]);
        if (maxStops >= 2)
          for (let b = a + 1; b < n; b++) for (const c2 of allowed) plans.push([{ afterLap: a, compound: c }, { afterLap: b, compound: c2 }]);
      }
  const scored = plans.map((stops) => ({ stops, timeS: raceTime(input, stops) }));
  scored.sort((x, y) => x.timeS - y.timeS || x.stops.length - y.stops.length);
  const best = scored[0]!.timeS;
  return scored.map((s) => ({ ...s, deltaS: s.timeS - best, label: describe(s.stops) }));
}
