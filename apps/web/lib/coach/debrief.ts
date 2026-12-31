import { coachTip, type CoachTip, type CornerDelta, type CornerKind } from './corners';

/** What the debrief shows and the debrief coach is given: the player's race, corner by corner. */
export interface CornerSummary {
  corner: string;
  kind: CornerKind;
  /** Average time lost per clean lap (s). */
  avgLossS: number;
  /** Time lost on the best lap (s). */
  bestLapLossS: number;
  /** Averages over clean laps, as for a single lap's delta. */
  brakeEarlyM: number | null;
  minSpeedDeltaKph: number;
  exitSpeedDeltaKph: number;
  tip: CoachTip | null;
}

export interface DebriefSummary {
  track: string;
  laps: { lap: number; timeS: number; valid: boolean }[];
  cleanLaps: number;
  bestLapS: number | null;
  /** Time per lap the corners could give back if every one matched the best lap's best (s). */
  corners: CornerSummary[];
  position: number | null;
  carCount: number;
  /** Habits remembered across visits. */
  driver: string[];
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r = (x: number, dp = 2) => Math.round(x * 10 ** dp) / 10 ** dp;

export function summarise(
  laps: readonly { lap: number; timeS: number; valid: boolean; corners: CornerDelta[] }[],
  meta: { track: string; position: number | null; carCount: number; driver: string[] },
): DebriefSummary {
  const clean = laps.filter((l) => l.valid);
  const best = clean.reduce<(typeof clean)[number] | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
  const names = (best ?? clean[0] ?? laps[0])?.corners ?? [];
  const corners = names.map((c0) => {
    const all = clean.map((l) => l.corners.find((c) => c.corner === c0.corner)).filter((c): c is CornerDelta => Boolean(c));
    const braked = all.map((c) => c.brakeEarlyM).filter((x): x is number => x !== null);
    const mean: CornerDelta = {
      corner: c0.corner,
      kind: c0.kind,
      lossS: r(avg(all.map((c) => c.lossS))),
      brakeEarlyM: braked.length ? Math.round(avg(braked)) : null,
      minSpeedDeltaKph: Math.round(avg(all.map((c) => c.minSpeedDeltaKph))),
      exitSpeedDeltaKph: Math.round(avg(all.map((c) => c.exitSpeedDeltaKph))),
    };
    const onBest = best?.corners.find((c) => c.corner === c0.corner);
    return {
      corner: c0.corner,
      kind: c0.kind,
      avgLossS: mean.lossS,
      bestLapLossS: onBest ? onBest.lossS : mean.lossS,
      brakeEarlyM: mean.brakeEarlyM,
      minSpeedDeltaKph: mean.minSpeedDeltaKph,
      exitSpeedDeltaKph: mean.exitSpeedDeltaKph,
      tip: all.length ? coachTip([mean]) : null,
    };
  });
  return {
    track: meta.track,
    laps: laps.map((l) => ({ lap: l.lap, timeS: r(l.timeS, 3), valid: l.valid })),
    cleanLaps: clean.length,
    bestLapS: best ? r(best.timeS, 3) : null,
    corners,
    position: meta.position,
    carCount: meta.carCount,
    driver: meta.driver,
  };
}

/** The rule-based debrief: what the report says without a model. */
export function debriefFallback(s: DebriefSummary): { headline: string; paragraphs: string[]; focus: string[] } {
  if (s.cleanLaps === 0) {
    return {
      headline: 'No clean laps to learn from',
      paragraphs: ['Every lap had a pit stop or a track-limits strike, so the coach has nothing to compare. Keep it inside the white lines next time and the corner report fills in.'],
      focus: [],
    };
  }
  const ranked = [...s.corners].filter((c) => c.tip).sort((a, b) => b.avgLossS - a.avgLossS);
  const top = ranked.slice(0, 2);
  const total = s.corners.reduce((a, c) => a + Math.max(0, c.avgLossS), 0);
  const where = s.position ? `P${s.position} of ${s.carCount}` : 'A finish';
  const paragraphs = [
    `${where}. Your best clean lap was ${s.bestLapS!.toFixed(3)} s; the braking zones cost about ${total.toFixed(1)} s a lap against the reference.`,
    ...top.map((c) => `${c.corner}: ${c.avgLossS.toFixed(2)} s a lap. ${c.tip!.text}`),
  ];
  if (s.driver.length) paragraphs.push(`What the crew keeps seeing over your visits: ${s.driver[0]!.charAt(0).toLowerCase()}${s.driver[0]!.slice(1)}.`);
  return {
    headline: top[0] ? `${top[0].corner} is where the lap time is` : 'Tidy laps: within a tenth everywhere',
    paragraphs,
    focus: top.map((c) => c.corner),
  };
}
