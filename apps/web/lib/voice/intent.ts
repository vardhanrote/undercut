import type { DriverQuestion } from '@/lib/tactical/triggers';

/**
 * What the driver asked, from the transcript: keyword rules, no model call. A box question wins
 * over tyres ("pit for new tyres?" is about stopping), then tyres, then driving, then gaps.
 * Returns null for anything else, including Whisper's guesses on silence ("Thank you.").
 */
const RULES: [DriverQuestion, RegExp][] = [
  ['box', /\b(box|boxing|pit|pits|pitting|stop|stopping)\b/],
  ['tyres', /\b(tyres?|tires?|grip|rubber|deg|degradation|softs?|mediums?|hards?)\b/],
  ['pace', /\b(driving|losing time|lap time|faster|quicker|corners?|brak\w*|tips?|coach|improve|how am i doing)\b/],
  ['gap', /\b(gap|gaps|ahead|behind|in front|front|back|position|interval|who|catch\w*|p\d+)\b/],
];

export function questionFrom(text: string): DriverQuestion | null {
  const t = text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ');
  for (const [q, re] of RULES) if (re.test(t)) return q;
  return null;
}
