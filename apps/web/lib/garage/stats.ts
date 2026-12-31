/**
 * Garage statistics (pure, browser-safe): turn test runs into one number to compare
 * setups by, and decide whether a difference is real or lap-to-lap noise.
 */
import { lapTimeOnGrip, tyreGrip, type Compound, type TestRunResult } from '@undercut/sim';

/** Laps in the stint the setup is judged over: grip on worn tyres counts, not just a fast lap. */
export const STINT_LAPS = 12;
/** The smallest gain worth keeping a change for (s per lap). */
export const MIN_GAIN_S = 0.02;
/** How many standard errors a gain must clear to count as real. */
export const SIGNIFICANCE = 2;

export interface RunStats {
  /** Every flying lap from every seed. */
  laps: number[];
  meanLap: number;
  /** Lap-to-lap standard deviation (after the wear correction). */
  sdLap: number;
  /** Mean lap on stint-average tyres (STINT_LAPS laps): what the critic compares. */
  stintPace: number;
  /** Per-lap samples of stint pace. */
  samples: number[];
  understeer: number;
  understeerSlow: number;
  understeerFast: number;
  wearPerLap: number;
  topSpeedKph: number;
  offs: number;
}

const mean = (a: readonly number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const variance = (a: readonly number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
};

/** Average wear over a STINT_LAPS stint for a given wear per lap. */
const stintWear = (wearPerLap: number) => wearPerLap * ((STINT_LAPS + 1) / 2);

/**
 * A lap time converted to what it would be on stint-average tyres: corrects each test lap
 * for its own wear (removes the trend within a run) and charges fast-wearing setups.
 */
export function onStintTyres(lapS: number, lapWear: number, wearPerLap: number, compound: Compound = 'medium'): number {
  const gLap = tyreGrip({ compound, wear: lapWear, distance: 0 });
  const gStint = tyreGrip({ compound, wear: stintWear(wearPerLap), distance: 0 });
  return lapTimeOnGrip(lapS, gStint / gLap);
}

/** Extra time per lap, averaged over a stint, that tyre wear costs compared with fresh tyres. */
export function stintPenalty(meanLap: number, wearPerLap: number, compound: Compound = 'medium'): number {
  return onStintTyres(meanLap, 0, wearPerLap, compound) - meanLap;
}

/**
 * Summarise test runs. `raceWearScale` converts the run's wear to race wear (the runs use
 * light wear so the lap trend stays small; the race wears tyres faster).
 */
export function summariseRuns(runs: readonly TestRunResult[], raceWearScale = 1, compound: Compound = 'medium'): RunStats {
  const laps = runs.flatMap((r) => r.lapTimes);
  const meanLap = mean(laps);
  const wearPerLap = mean(runs.map((r) => r.wearPerLap)) * raceWearScale;
  const samples = runs.flatMap((r) => r.lapTimes.map((t, i) => onStintTyres(t, r.lapWear[i] ?? 0, wearPerLap, compound)));
  return {
    laps,
    meanLap,
    sdLap: Math.sqrt(variance(samples)),
    stintPace: mean(samples),
    samples,
    understeer: mean(runs.map((r) => r.understeer)),
    understeerSlow: mean(runs.map((r) => r.understeerSlow)),
    understeerFast: mean(runs.map((r) => r.understeerFast)),
    wearPerLap,
    topSpeedKph: mean(runs.map((r) => r.topSpeedKph)),
    offs: runs.reduce((s, r) => s + r.offs, 0),
  };
}

export interface Verdict {
  keep: boolean;
  /** Seconds per lap gained against the current best (positive = faster). */
  gain: number;
  /** Standard error of that gain (Welch). */
  se: number;
  /** Why, in a few words, for the timeline. */
  reason: string;
}

/**
 * The critic: keep a change only if it is faster by more than MIN_GAIN_S and by more than
 * SIGNIFICANCE standard errors of the lap-to-lap noise (Welch's unequal-variance test).
 */
export function judge(best: RunStats, candidate: RunStats): Verdict {
  const gain = best.stintPace - candidate.stintPace;
  const se = Math.sqrt(variance(best.samples) / best.samples.length + variance(candidate.samples) / candidate.samples.length);
  if (candidate.offs > best.offs) return { keep: false, gain, se, reason: 'went off the track' };
  if (gain <= 0) return { keep: false, gain, se, reason: 'slower' };
  if (gain < MIN_GAIN_S) return { keep: false, gain, se, reason: 'too small to matter' };
  if (gain < SIGNIFICANCE * se) return { keep: false, gain, se, reason: 'inside the noise' };
  return { keep: true, gain, se, reason: 'faster, and clear of the noise' };
}
