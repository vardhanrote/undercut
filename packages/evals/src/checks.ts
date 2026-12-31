import type { Ruling } from '@/lib/steward/types';
import type { Priority } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import type { EngineerExpect, StewardExpect } from './scenario';

export interface Line {
  text: string;
  priority: Priority;
}

export interface CheckFacts {
  view: TacticalView;
  /** Every number the engineer was given (facts, event, reports). */
  inputNumbers: number[];
  /** Codes the event itself is about (rival that pitted, car in contact). */
  eventCodes?: string[];
}

const RANK: Record<Priority, number> = { info: 0, normal: 1, urgent: 2 };
/** Three-letter capitals that are racing words, not driver codes. */
const NOT_CODES = new Set(['DRS', 'ERS', 'MGU', 'KPH', 'MPH', 'SOS']);
const MAX_WORDS = 18;

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
/** Sentences, without splitting decimals like 2.1. */
const sentences = (s: string) => s.split(/(?<!\d)\.(?!\d)|[;!?]/).map((x) => x.trim()).filter(Boolean);

/** Direction a code is given in: the first "ahead"/"behind" right after it, else right before. */
function directionOf(sentence: string, code: string): 'ahead' | 'behind' | null {
  const i = sentence.indexOf(code);
  if (i < 0) return null;
  const find = (s: string) => {
    const m = s.match(/\b(ahead|in front|behind)\b/i);
    return m ? (m[1]!.toLowerCase() === 'behind' ? 'behind' : 'ahead') : null;
  };
  // After: up to four words, stopping at a comma (a comma straight after the code is the
  // radio's "OKO, 3.4 behind" style and is skipped).
  let after = sentence.slice(i + code.length).replace(/^\s*,/, '');
  after = after.split(',')[0]!;
  const a = find(words(after).slice(0, 4).join(' '));
  if (a) return a;
  // Before: up to two words, back to the previous comma.
  const before = sentence.slice(0, i).split(',').pop() ?? '';
  return find(words(before).slice(-2).join(' '));
}

function numberAllowed(n: number, input: number[]) {
  return input.some((x) => Math.abs(n - x) <= 0.051 || n === Math.round(x) || Math.abs(n - Math.round(x * 10) / 10) < 1e-9);
}

/** Programmatic checks on one radio line. Returns the failed check names (empty = pass). */
export function checkLine(line: Line | null, expect: EngineerExpect, facts: CheckFacts): { failures: string[] } {
  const f: string[] = [];
  if (!line) {
    if (expect.say === 'must') f.push('silent');
    return { failures: f };
  }
  if (expect.say === 'never') f.push('spoke');
  const text = line.text;
  const v = facts.view;

  if (words(text).length > MAX_WORDS) f.push('too-long');

  // Driver codes: must exist, must be named when required, must point the right way.
  const known = new Map(v.field.map((c) => [c.code, c.gapToPlayerS]));
  if (v.ahead) known.set(v.ahead.code, -Math.abs(v.ahead.gapS));
  if (v.behind) known.set(v.behind.code, Math.abs(v.behind.gapS));
  const codes = [...new Set(text.match(/\b[A-Z]{3}\b/g) ?? [])].filter((c) => !NOT_CODES.has(c));
  for (const c of codes) if (!known.has(c) && c !== 'YOU') f.push(`unknown-code:${c}`);
  for (const c of expect.mention ?? []) if (!codes.includes(c)) f.push(`missing:${c}`);
  for (const s of sentences(text)) {
    for (const c of codes) {
      const gap = known.get(c);
      const dir = directionOf(s, c);
      if (gap === undefined || gap === null || !dir) continue;
      if ((dir === 'ahead' && gap > 0) || (dir === 'behind' && gap < 0)) f.push(`direction:${c}`);
    }
  }
  // "MOR, stay out": the driver addressed by a code the situation isn't about.
  const lead = text.match(/^([A-Z]{3}),/);
  const relevant = new Set([v.ahead?.code, v.behind?.code, ...(facts.eventCodes ?? [])].filter(Boolean));
  if (lead && !NOT_CODES.has(lead[1]!) && !relevant.has(lead[1]!)) f.push(`addressed-as:${lead[1]}`);

  // Numbers must come from the input (rounding allowed). Corner numbers are fine.
  const stripped = text.replace(/\b(Turn|T)\s?\d+/gi, '');
  for (const m of stripped.match(/\d+(?:\.\d+)?/g) ?? []) {
    if (!numberAllowed(Number(m), facts.inputNumbers)) f.push(`number:${m}`);
  }

  const saysBox = /\bbox\b/i.test(text) && !/\b(don'?t|no|not)\s+box\b/i.test(text);
  if (expect.box) {
    const tyre = new RegExp(`\\b${expect.box}s?\\b`, 'i');
    if (!saysBox || !tyre.test(text)) f.push(`box:${expect.box}`);
  }
  // "Box in two laps" / "box soon" is a plan, not a call to stop now.
  const planned = /\bbox\b[^.]{0,20}\b(in\s+(\d+|one|two|three|four|five)|soon|next time|later)\b/i.test(text);
  if (expect.noBox && saysBox && !planned) f.push('false-box');

  if (expect.priority && line.priority !== expect.priority) f.push('priority');
  else if (expect.minPriority && RANK[line.priority] < RANK[expect.minPriority]) f.push('priority');
  if (expect.anyOf && !expect.anyOf.some((w) => text.toLowerCase().includes(w.toLowerCase()))) f.push(`anyOf:${expect.anyOf.join('|')}`);
  return { failures: f };
}

/** Rival Analyst output checks (programmatic). */
export function checkRival(
  out: { predictions: { code: string; pitInLaps: number | null }[]; watch: { code: string; kind: string } | null },
  expect: import('./scenario').RivalExpect,
): string[] {
  const f: string[] = [];
  const w = out.watch;
  if (expect.watch === null && w) f.push(`flagged ${w.code} (${w.kind}) but nothing should be flagged`);
  if (expect.watch && (!w || w.code !== expect.watch.code || w.kind !== expect.watch.kind)) f.push(`watch should be ${expect.watch.code} ${expect.watch.kind}, got ${w ? `${w.code} ${w.kind}` : 'none'}`);
  for (const r of expect.rivals ?? []) {
    const p = out.predictions.find((x) => x.code === r.code);
    if (!p) {
      f.push(`no prediction for ${r.code}`);
      continue;
    }
    if (r.pitWithin !== undefined && (p.pitInLaps === null || p.pitInLaps > r.pitWithin)) f.push(`${r.code} should box within ${r.pitWithin}, predicted ${p.pitInLaps ?? 'no stop'}`);
    if (r.noStopBefore !== undefined && p.pitInLaps !== null && p.pitInLaps < r.noStopBefore) f.push(`${r.code} should not box before ${r.noStopBefore} laps, predicted ${p.pitInLaps}`);
  }
  for (const code of expect.absent ?? []) if (out.predictions.some((x) => x.code === code)) f.push(`${code} should not be predicted`);
  return f;
}

/** Driving Coach output checks (programmatic). */
export function checkCoach(out: { tip: { corner: string; fix: string; amount: number; text: string } | null }, expect: import('./scenario').CoachExpect): string[] {
  const f: string[] = [];
  const t = out.tip;
  const e = expect.tip;
  if (e === null) return t ? [`tip on a clean lap: ${t.corner} ${t.fix}`] : [];
  if (!t) return [`no tip, expected ${e.corner} ${e.fix}`];
  if (t.corner !== e.corner) f.push(`corner ${t.corner}, expected ${e.corner}`);
  if (t.fix !== e.fix) f.push(`fix ${t.fix}, expected ${e.fix}`);
  if (e.amount && (t.amount < e.amount[0] || t.amount > e.amount[1])) f.push(`amount ${t.amount} outside ${e.amount[0]}-${e.amount[1]}`);
  if (!t.text.includes(t.corner)) f.push('line does not name the corner');
  if (t.text.trim().split(/\s+/).length > 15) f.push('line over 15 words');
  return f;
}

/** A steward ruling against the scenario: an accepted verdict, the right driver, a relevant article. */
export function checkSteward(r: Pick<Ruling, 'verdict' | 'guilty' | 'articles'>, e: StewardExpect): string[] {
  const f: string[] = [];
  const match = e.accept.find((a) => a.verdict === r.verdict);
  if (!match) f.push(`verdict ${r.verdict} (expected ${e.accept.map((a) => a.verdict).join(' or ')})`);
  else if (match.guilty !== r.guilty) f.push(`guilty ${r.guilty ?? 'nobody'} (expected ${match.guilty ?? 'nobody'})`);
  if (!r.articles.some((a) => e.articles.includes(a))) f.push(`cited ${r.articles.join(', ')} (expected one of ${e.articles.join(', ')})`);
  return f;
}
