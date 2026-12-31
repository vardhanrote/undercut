import { PENALTY_LABEL } from '@undercut/data/sporting-code';
import type { Highlight } from '@/lib/replay/director';
import type { Incident, Ruling } from './types';

/**
 * Puts every contact the stewards look at into the replay reel (10 s around it), so the debrief
 * can show it. Director highlights that overlap one give way.
 */
export function withIncidents(reel: Highlight[], incidents: Incident[], idOf: (code: string) => number): Highlight[] {
  const out = [...reel];
  for (const i of incidents) {
    if (i.kind !== 'contact') continue;
    const startT = Math.max(0, i.timeS - 6);
    const endT = i.timeS + 4;
    const h: Highlight = { kind: 'contact', startT, endT, cars: [idOf(i.rear.code), idOf(i.front.code)], score: 99, title: `Incident: ${i.rear.code} and ${i.front.code}` };
    for (let k = out.length - 1; k >= 0; k--) if (out[k]!.startT < endT && startT < out[k]!.endT) out.splice(k, 1);
    out.push(h);
  }
  return out.sort((a, b) => a.startT - b.startT);
}

/** Index of the reel highlight that shows this moment, or -1. */
export function highlightAt(reel: Highlight[], t: number): number {
  return reel.findIndex((h) => h.startT <= t && t <= h.endT);
}

/** Seconds added to a driver's race time by these rulings. */
export function penaltySeconds(rulings: Ruling[], code: string): number {
  return rulings.filter((r) => r.guilty === code).reduce((s, r) => s + (r.verdict === 'time_5s' ? 5 : r.verdict === 'time_10s' ? 10 : r.verdict === 'drive_through' ? 20 : 0), 0);
}

export function verdictLabel(r: Ruling): string {
  return PENALTY_LABEL[r.verdict] + (r.guilty ? ` for ${r.guilty}` : '');
}
