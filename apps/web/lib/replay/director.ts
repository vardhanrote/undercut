import { STRIDE, type Replay } from './recorder';

/**
 * The AI Director, rule-based: scores every moment of the race for how much a TV director would
 * want it (overtakes, contact, close battles near the front, the player's own fights), then
 * picks the best non-overlapping highlights and the shots to cut between.
 */

export type HighlightKind = 'start' | 'overtake' | 'contact' | 'battle' | 'pit' | 'finish';

export interface Highlight {
  kind: HighlightKind;
  /** Replay time window (s since lights out). */
  startT: number;
  endT: number;
  /** Cars to keep in shot, the main one first. */
  cars: number[];
  /** Score that won it a place (for ordering and tests). */
  score: number;
  /** Plain caption, e.g. "OKO passes VAR for P4". */
  title: string;
}

export type ShotKind = 'trackside' | 'chase' | 'heli' | 'onboard';
export interface Shot {
  kind: ShotKind;
  startT: number;
  endT: number;
  car: number;
}

const PLAYER = 0;
const BATTLE_GAP_S = 1;

/** Interest per frame from close battles: closer, further up the order and the player's count more. */
function battleScores(r: Replay): { score: Float32Array; pair: Int16Array } {
  const score = new Float32Array(r.frames);
  const pair = new Int16Array(r.frames * 2).fill(-1);
  const per = r.carCount * STRIDE;
  const ids = [...Array(r.carCount).keys()];
  for (let f = 0; f < r.frames; f++) {
    const o = f * per;
    const dist = (c: number) => r.data[o + c * STRIDE + 6]!;
    const speed = (c: number) => Math.max(15, r.data[o + c * STRIDE + 4]!);
    const order = ids.slice().sort((a, b) => dist(b) - dist(a));
    for (let k = 0; k + 1 < order.length; k++) {
      const a = order[k]!;
      const b = order[k + 1]!;
      const gap = (dist(a) - dist(b)) / speed(b);
      if (gap > BATTLE_GAP_S) continue;
      const s = (1 - gap) * (1 + (order.length - k) / order.length) * (a === PLAYER || b === PLAYER ? 1.6 : 1);
      if (s > score[f]!) {
        score[f] = s;
        pair[f * 2] = a;
        pair[f * 2 + 1] = b;
      }
    }
  }
  return { score, pair };
}

const frameAt = (r: Replay, t: number) => {
  let lo = 0;
  let hi = r.frames - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (r.times[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};

export function highlights(r: Replay, codes: readonly string[], max = 6, windowS = 10): Highlight[] {
  if (r.frames < 10) return [];
  const end = r.times[r.frames - 1]!;
  const clip = (a: number, b: number) => [Math.max(0, a), Math.min(end, b)] as const;
  const cand: Highlight[] = [];
  const [s0, s1] = clip(0, windowS + 2);
  cand.push({ kind: 'start', startT: s0, endT: s1, cars: [PLAYER], score: 6, title: 'Lights out' });
  for (const e of r.events) {
    if (e.type === 'overtake') {
      const [a, b] = clip(e.t - windowS * 0.6, e.t + windowS * 0.4);
      const me = e.car === PLAYER || e.passed === PLAYER;
      cand.push({ kind: 'overtake', startT: a, endT: b, cars: [e.car, e.passed], score: (me ? 8 : 4) + Math.max(0, 6 - e.position) * 0.4, title: `${codes[e.car]} passes ${codes[e.passed]} for P${e.position}` });
    } else if (e.type === 'contact') {
      const [a, b] = clip(e.t - windowS * 0.5, e.t + windowS * 0.5);
      cand.push({ kind: 'contact', startT: a, endT: b, cars: [e.a, e.b], score: 6 + Math.min(4, e.closingSpeed / 3), title: `Contact: ${codes[e.a]} and ${codes[e.b]}` });
    } else if (e.type === 'pitIn' && e.car === PLAYER) {
      const [a, b] = clip(e.t - 2, e.t + windowS - 2);
      cand.push({ kind: 'pit', startT: a, endT: b, cars: [PLAYER], score: 3, title: `${codes[PLAYER]} into the pits` });
    } else if (e.type === 'finish' && e.position === 1) {
      const [a, b] = clip(e.t - windowS + 2, e.t + 2);
      cand.push({ kind: 'finish', startT: a, endT: b, cars: [e.car], score: 7, title: `${codes[e.car]} takes the chequered flag` });
    }
  }
  // Battles: the best sustained window between events.
  const { score, pair } = battleScores(r);
  const w = Math.max(1, Math.round(windowS * (r.frames / Math.max(1, end))));
  let sum = 0;
  const windows: { f: number; s: number }[] = [];
  for (let f = 0; f < r.frames; f++) {
    sum += score[f]!;
    if (f >= w) sum -= score[f - w]!;
    if (f >= w - 1) windows.push({ f: f - w + 1, s: sum / w });
  }
  windows.sort((a, b) => b.s - a.s);
  for (const x of windows.slice(0, 40)) {
    if (x.s < 0.3) break;
    const mid = x.f + (w >> 1);
    const a = pair[mid * 2]!;
    const b = pair[mid * 2 + 1]!;
    if (a < 0) continue;
    cand.push({ kind: 'battle', startT: r.times[x.f]!, endT: r.times[Math.min(r.frames - 1, x.f + w)]!, cars: [b, a], score: 2 + x.s * 3, title: `${codes[b]} hunts ${codes[a]}` });
  }
  // Greedy: best first, no overlaps; then in race order.
  const chosen: Highlight[] = [];
  for (const h of cand.sort((a, b) => b.score - a.score)) {
    if (chosen.length >= max) break;
    if (chosen.some((c) => h.startT < c.endT + 1 && c.startT < h.endT + 1)) continue;
    chosen.push(h);
  }
  return chosen.sort((a, b) => a.startT - b.startT);
}

/** The cut list for one highlight: a wide establishing shot, then closer, then the onboard. */
export function shotsFor(h: Highlight): Shot[] {
  const plan: ShotKind[] =
    h.kind === 'start' ? ['heli', 'chase'] : h.kind === 'contact' ? ['trackside', 'chase', 'heli'] : h.kind === 'pit' ? ['chase', 'trackside'] : ['trackside', 'chase', 'onboard'];
  const len = (h.endT - h.startT) / plan.length;
  return plan.map((kind, i) => ({ kind, startT: h.startT + i * len, endT: h.startT + (i + 1) * len, car: kind === 'onboard' && h.cars[1] !== undefined ? h.cars[1] : h.cars[0]! }));
}

export { frameAt };
