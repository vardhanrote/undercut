/**
 * Searching the sporting code (pure, no model): BM25 keyword search, the fallback, and cosine
 * ranking over pre-computed embeddings, the main path. describeIncident() writes the query.
 */
import { SPORTING_CODE, articleText, type Article } from '@undercut/data/sporting-code';
import { ordinal } from './rules';
import type { Incident } from './types';

const STOP = new Set('a an the of to and or in on at by for is are was were be it its this that with into as from their them they his her not no if when after before than so who which while has have had any all each'.split(' '));

/** Lower-case words, filler dropped, light stemming (plural and -ing/-ed endings). */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9.\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/\.+$/, ''))
    .filter((w) => w && !STOP.has(w))
    .map(stem);
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

const DOCS = SPORTING_CODE.map((a) => tokens(articleText(a)));
const AVG_LEN = DOCS.reduce((n, d) => n + d.length, 0) / DOCS.length;
const DF = new Map<string, number>();
for (const d of DOCS) for (const t of new Set(d)) DF.set(t, (DF.get(t) ?? 0) + 1);

/** BM25 (k1 1.2, b 0.75) over the articles. */
export function bm25Search(query: string, k: number): Article[] {
  const q = tokens(query);
  const N = DOCS.length;
  const scores = DOCS.map((d, i) => {
    let s = 0;
    for (const t of q) {
      const f = d.filter((x) => x === t).length;
      if (!f) continue;
      const idf = Math.log(1 + (N - DF.get(t)! + 0.5) / (DF.get(t)! + 0.5));
      s += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.length) / AVG_LEN));
    }
    return { i, s };
  });
  return scores
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => SPORTING_CODE[x.i]!);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return dot / (Math.sqrt(na * nb) || 1);
}

/** Articles ranked by cosine similarity of their embeddings (same order as SPORTING_CODE) to the query's. */
export function cosineSearch(query: number[], vectors: number[][], k: number): Article[] {
  return vectors
    .map((v, i) => ({ i, s: cosine(query, v) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => SPORTING_CODE[x.i]!);
}

const kph = (n: number) => `${Math.round(n)} km/h`;

/** The incident in plain words: the search query and the model's account of the evidence. */
export function describeIncident(i: Incident): string {
  const where = i.corner ? `at ${i.corner}` : 'on the straight';
  if (i.kind === 'trackLimits') {
    return `Lap ${i.lap}, ${where}: ${i.code} went beyond the white line with all four wheels, the ${ordinal(i.strike)} time beyond the track limits this race${i.forcedOff ? ', just after contact with another car (possibly forced off)' : ''}.`;
  }
  const { front, rear } = i;
  const parts = [`Lap ${i.lap}, ${where}: contact between ${rear.code} (behind) and ${front.code} (ahead), closing speed ${kph(i.closingKph)}.`];
  parts.push(
    i.layout === 'nose_to_tail'
      ? `${rear.code} ran into the back of ${front.code}; they were nose to tail, ${i.gapAlongM.toFixed(1)} m apart along the track.`
      : `They were side by side; ${rear.code}'s car was ${i.gapAlongM.toFixed(1)} m behind ${front.code}'s along the track (${i.gapAlongM <= 2.5 ? 'level with the mirrors, a proper overlap' : 'not level with the mirrors'}).`,
  );
  for (const c of [front, rear]) {
    const bits = [`${c.code}: ${kph(c.speedKph)}`];
    const otherCode = c === front ? rear.code : front.code;
    if (Math.abs(c.movedTowardM) >= 0.2) bits.push(c.movedTowardM > 0 ? `steered ${c.movedTowardM.toFixed(1)} m across towards ${otherCode} in the last half second` : `moved ${(-c.movedTowardM).toFixed(1)} m away from ${otherCode}`);
    if (c.offTrackBefore) bits.push('was rejoining the track after going beyond the white line');
    if (c.positionAfter > c.positionBefore) bits.push(`lost ${c.positionAfter - c.positionBefore} position${c.positionAfter - c.positionBefore > 1 ? 's' : ''}`);
    if (c.offTrackAfter) bits.push('ended up off the track');
    if (c.speedLossKph >= 20) bits.push(`lost ${kph(c.speedLossKph)}`);
    parts.push(bits.join(', ') + '.');
  }
  return parts.join(' ');
}
