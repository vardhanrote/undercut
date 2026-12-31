/**
 * Rival pit predictions from public timing data (pure, browser-safe): used by the Rival
 * Analyst agent on the server and by the pit-wall view in the browser.
 */
import { COMPOUNDS, COMPOUND_IDS, expectedWearPerLap, rankStrategies, type Compound } from '@undercut/sim';
import type { FieldCar, TacticalView } from './view';

export interface RivalPrediction {
  pitInLaps: number | null;
  compound: Compound | null;
  confidence: number;
}

/**
 * Wear per lap for every compound on this track today, from what we can know: our own tyres'
 * observed rate (same track, same conditions) or the typical rate before that.
 */
function trackWearRates(v: TacticalView): Record<Compound, number> {
  const ours = v.tyre.laps >= 1 && v.tyre.wearPerLap > 0 ? v.tyre.wearPerLap / COMPOUNDS[v.tyre.compound].wearRate : null;
  const out = {} as Record<Compound, number>;
  for (const c of COMPOUND_IDS) out[c] = ours !== null ? ours * COMPOUNDS[c].wearRate : expectedWearPerLap(c, v.lapLengthM, v.wearScale);
  return out;
}

/**
 * predict_rival_pit: what the rival's own strategist will probably do, from public timing data.
 * It runs the same strategy model the teams use on the rival's estimated tyre wear (its stint
 * length times today's wear rate for that compound) and takes the best plan's first stop.
 * Confidence grows with how much better that plan is than waiting longer, and with a visible
 * pace drop on the timing screen.
 */
export function predictRivalPit(r: FieldCar, v: TacticalView): RivalPrediction {
  const lapsLeft = Math.max(1, v.totalLaps - v.lap + 1);
  if (lapsLeft <= 1) return { pitInLaps: null, compound: null, confidence: 0.95 };
  const rates = trackWearRates(v);
  const wear = Math.min(1, rates[r.compound] * r.tyreLaps);
  const plans = rankStrategies({ lapsLeft, compound: r.compound, wear, wearPerLap: rates, baseLapS: v.baseLapS, pitLossS: v.pitLossS });
  const best = plans[0]!;
  const first = best.stops[0] ?? null;
  // The best plan that stops at a clearly different time (or not at all): how much worse is it?
  const differs = (stop: number | null) => (first === null ? stop !== null : stop === null || Math.abs(stop - first.afterLap) >= 2);
  const alt = plans.find((p) => differs(p.stops[0]?.afterLap ?? null));
  const margin = alt ? alt.timeS - best.timeS : 6;
  let confidence = 0.5 + Math.min(0.4, margin / 8);
  const drop = paceDrop(r);
  if (first && first.afterLap <= 2 && drop !== null && drop > 1) confidence += 0.05;
  return { pitInLaps: first ? first.afterLap : null, compound: first ? first.compound : null, confidence: Number(Math.min(0.95, confidence).toFixed(2)) };
}

export function paceDrop(r: FieldCar): number | null {
  return r.lastLapS != null && r.bestLapS != null ? Number((r.lastLapS - r.bestLapS).toFixed(1)) : null;
}

