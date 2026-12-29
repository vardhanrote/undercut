import { COMPOUNDS, COMPOUND_IDS, expectedWearPerLap, rankStrategies, type Compound, type StrategyOption } from '@undercut/sim';
import type { TacticalView } from './view';

export interface Features {
  /** Laps still to run, including the current one. */
  lapsLeft: number;
  lastLap: boolean;
  /** Laps until the current set reaches its cliff (0 if past it). */
  lapsToCliff: number;
  /** The cliff arrives within two laps and before the flag. */
  cliffSoon: boolean;
  /** The three best plans for the rest of the race. */
  strategy: StrategyOption[];
  /** The best plan stops within the next two laps. */
  pitWindowOpen: boolean;
  /** Boxing at the end of this lap beats every plan that waits, by more than a second. */
  boxThisLap: boolean;
  drsRange: boolean;
  underThreat: boolean;
  energyCritical: boolean;
  energyLow: boolean;
}

/** Wear per lap for every compound, scaled from what the current set is doing. */
export function wearRates(v: TacticalView): Record<Compound, number> {
  const out = {} as Record<Compound, number>;
  const observed = v.tyre.laps >= 1 && v.tyre.wearPerLap > 0 ? v.tyre.wearPerLap / COMPOUNDS[v.tyre.compound].wearRate : null;
  for (const c of COMPOUND_IDS) {
    out[c] = observed !== null ? observed * COMPOUNDS[c].wearRate : expectedWearPerLap(c, v.lapLengthM, v.wearScale);
  }
  return out;
}

export function computeFeatures(v: TacticalView): Features {
  const lapsLeft = Math.max(1, v.totalLaps - v.lap + 1);
  const lastLap = v.lap >= v.totalLaps;
  const rates = wearRates(v);
  const wpl = rates[v.tyre.compound];
  const lapsToCliff = Math.max(0, v.tyre.cliff - v.tyre.wear) / Math.max(1e-6, wpl);
  const strategy = rankStrategies({
    lapsLeft,
    compound: v.tyre.compound,
    wear: v.tyre.wear,
    wearPerLap: rates,
    baseLapS: v.baseLapS,
    pitLossS: v.pitLossS,
  });
  const best = strategy[0]!;
  const firstStop = best.stops[0]?.afterLap ?? Infinity;
  const canStop = !lastLap && !v.inPit;
  const bestWaiting = strategy.find((o) => o.stops[0]?.afterLap !== 1);
  return {
    lapsLeft,
    lastLap,
    lapsToCliff,
    cliffSoon: lapsToCliff < 2 && lapsToCliff < lapsLeft,
    strategy: strategy.slice(0, 3),
    pitWindowOpen: canStop && firstStop <= 2,
    boxThisLap: canStop && firstStop === 1 && (bestWaiting ? bestWaiting.timeS - best.timeS > 1 : true),
    drsRange: v.ahead !== null && v.ahead.gapS < 1,
    underThreat: v.behind !== null && v.behind.gapS < 1,
    energyCritical: v.energy.store < 0.12,
    energyLow: v.energy.store < 0.25,
  };
}
