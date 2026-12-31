import type { TacticalView } from '@/lib/tactical/view';
import { paceDrop, predictRivalPit } from '@/lib/tactical/rivals';
import type { RivalAnalystInput, RivalAnalystOutput } from './schema';

export { predictRivalPit, type RivalPrediction } from '@/lib/tactical/rivals';

/** Rivals this close (s) either side are worth predicting: the ones a pit stop could swap with us. */
export const RIVAL_WINDOW_S = 8;
/** A rival this close and about to box changes our race (undercut or overcut). */
export const WATCH_GAP_S = 4;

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
