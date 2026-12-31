import { COMPOUNDS, COMPOUND_IDS, expectedWearPerLap, rankStrategies, type Compound } from '@undercut/sim';
import type { FieldCar, TacticalView } from '@/lib/tactical/view';
import type { RivalAnalystInput, RivalAnalystOutput } from './schema';

/** Rivals this close (s) either side are worth predicting: the ones a pit stop could swap with us. */
export const RIVAL_WINDOW_S = 8;
/** A rival this close and about to box changes our race (undercut or overcut). */
export const WATCH_GAP_S = 4;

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

function paceDrop(r: FieldCar): number | null {
  return r.lastLapS != null && r.bestLapS != null ? Number((r.lastLapS - r.bestLapS).toFixed(1)) : null;
}

/** rival_history: the cars within the window on the timing screen, nearest first, with predictions. */
export function rivalAnalystInput(v: TacticalView, event: string): RivalAnalystInput {
  const rivals = v.field
    .filter((c) => c.gapToPlayerS !== null && c.gapToPlayerS !== 0 && !c.inPit && Math.abs(c.gapToPlayerS) < RIVAL_WINDOW_S)
    .sort((a, b) => Math.abs(a.gapToPlayerS!) - Math.abs(b.gapToPlayerS!))
    .slice(0, 4)
    .map((c) => {
      const p = predictRivalPit(c, v);
      return {
        code: c.code,
        gapS: Number(c.gapToPlayerS!.toFixed(1)),
        compound: c.compound,
        tyreLaps: c.tyreLaps,
        stops: c.stops,
        paceDropS: paceDrop(c),
        modelPitInLaps: p.pitInLaps,
        modelCompound: p.compound,
        modelConfidence: p.confidence,
      };
    });
  return { event, lap: v.lap, totalLaps: v.totalLaps, pitLossS: v.pitLossS, rivals };
}

/** The one rival move worth flagging: nearest car within 4 s that boxes this lap or next. */
export function watchFor(input: RivalAnalystInput, predictions: RivalAnalystOutput['predictions']): RivalAnalystOutput['watch'] {
  for (const r of input.rivals) {
    if (Math.abs(r.gapS) >= WATCH_GAP_S) continue;
    const p = predictions.find((x) => x.code === r.code);
    if (p?.pitInLaps != null && p.pitInLaps <= 2) return { code: r.code, kind: r.gapS > 0 ? 'undercut_threat' : 'overcut_chance' };
  }
  return null;
}

const NAME = { soft: 'softs', medium: 'mediums', hard: 'hards' } as const;

/** Rule-based result: trust the strategy model's prediction for each rival. */
export function rivalAnalystFallback(input: RivalAnalystInput): RivalAnalystOutput {
  const predictions = input.rivals.map((r) => ({ code: r.code, pitInLaps: r.modelPitInLaps, compound: r.modelCompound, confidence: r.modelConfidence }));
  const watch = watchFor(input, predictions);
  let summary: string;
  if (watch) {
    const p = predictions.find((x) => x.code === watch.code)!;
    const when = p.pitInLaps === 1 ? 'this lap' : 'next lap';
    const tyre = p.compound ? ` for ${NAME[p.compound]}` : '';
    summary = watch.kind === 'undercut_threat' ? `${watch.code} behind likely boxes ${when}${tyre}: undercut threat.` : `${watch.code} ahead likely boxes ${when}${tyre}: overcut chance.`;
  } else {
    const soonest = predictions.filter((p) => p.pitInLaps !== null).sort((a, b) => a.pitInLaps! - b.pitInLaps!)[0];
    const when = (n: number) => (n === 1 ? 'this lap' : n === 2 ? 'next lap' : `in about ${n} laps`);
    summary = soonest ? `${soonest.code} is the next to stop, ${when(soonest.pitInLaps!)}.` : 'Nobody near us should stop again.';
  }
  return { predictions, watch, summary };
}
