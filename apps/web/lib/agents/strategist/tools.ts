import { rankStrategies } from '@undercut/sim';
import { computeFeatures, wearRates } from '@/lib/tactical/features';
import type { TacticalView } from '@/lib/tactical/view';
import type { StrategistInput, StrategistOutput } from './schema';

/** simulate_strategy: the strategy model's best plans for the rest of the race. */
export function simulateStrategy(v: TacticalView, top = 4): StrategistInput['options'] {
  const f = computeFeatures(v);
  return rankStrategies({
    lapsLeft: f.lapsLeft,
    compound: v.tyre.compound,
    wear: v.tyre.wear,
    wearPerLap: wearRates(v),
    baseLapS: v.baseLapS,
    pitLossS: v.pitLossS,
  })
    .slice(0, top)
    .map((o) => ({ label: o.label, stops: o.stops, deltaS: Number(o.deltaS.toFixed(1)) }));
}

/** Rivals within 6 s either side: the cars an undercut or a cover would involve. */
export function nearbyRivals(v: TacticalView): StrategistInput['nearby'] {
  return v.field
    .filter((c) => c.gapToPlayerS !== null && c.gapToPlayerS !== 0 && Math.abs(c.gapToPlayerS) < 6)
    .map((c) => ({ code: c.code, gapS: Number(c.gapToPlayerS!.toFixed(1)), compound: c.compound, tyreLaps: c.tyreLaps, stops: c.stops, inPit: c.inPit }));
}

export function strategistInput(v: TacticalView, event: string): StrategistInput {
  const f = computeFeatures(v);
  return {
    event,
    lap: v.lap,
    totalLaps: v.totalLaps,
    position: v.position,
    tyre: { compound: v.tyre.compound, wear: Number(v.tyre.wear.toFixed(2)), laps: v.tyre.laps, lapsToCliff: Number(f.lapsToCliff.toFixed(1)) },
    pitLossS: v.pitLossS,
    options: simulateStrategy(v),
    nearby: nearbyRivals(v),
  };
}

/** Rule-based result: follow the model's best plan. */
export function strategistFallback(input: StrategistInput): StrategistOutput {
  const best = input.options[0];
  const stop = best?.stops[0];
  const lastLap = input.lap >= input.totalLaps;
  if (!best || !stop || lastLap) {
    return { call: 'stay_out', compound: null, boxInLaps: null, confidence: 0.7, reason: `${best?.label ?? 'No stop'} is quickest by the model.` };
  }
  const second = input.options[1];
  const margin = second ? second.deltaS : 5;
  return {
    call: stop.afterLap === 1 ? 'box_this_lap' : 'box_soon',
    compound: stop.compound,
    boxInLaps: stop.afterLap,
    confidence: Math.min(0.95, 0.55 + margin / 10),
    reason: `${best.label}, ${margin.toFixed(1)} s better than the next plan.`,
  };
}
