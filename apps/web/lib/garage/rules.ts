/**
 * Rule-based setup engineer (pure, browser-safe): the fallback when no model is available,
 * and the baseline the model is measured against. A coordinate search ordered by the
 * driver's complaint: try the knobs that address it first, keep going in a direction that
 * worked, try the other way (smaller) once when one didn't.
 */
import { SETUP_FIELDS, clampSetup, type Setup, type SetupField } from '@undercut/sim';
import type { Experiment } from './types';

export interface Move {
  field: SetupField;
  delta: number;
}

export type Complaint = 'understeer' | 'oversteer' | 'straights' | 'tyres' | 'braking' | 'general';

const STEP: Record<SetupField, number> = {
  frontWing: 2,
  rearWing: 2,
  frontArb: 2,
  rearArb: 2,
  rideHeight: 2,
  brakeBias: 0.02,
  tyrePsi: 1,
};

const GENERAL: Move[] = [
  { field: 'rearWing', delta: -2 },
  { field: 'frontWing', delta: 2 },
  { field: 'rideHeight', delta: -2 },
  { field: 'tyrePsi', delta: -1 },
  { field: 'frontArb', delta: -2 },
  { field: 'rearArb', delta: 2 },
  { field: 'brakeBias', delta: 0.02 },
  { field: 'rearWing', delta: 2 },
  { field: 'frontWing', delta: -2 },
  { field: 'rideHeight', delta: 2 },
  { field: 'tyrePsi', delta: 1 },
  { field: 'brakeBias', delta: -0.02 },
];

const FIRST: Record<Complaint, Move[]> = {
  understeer: [
    { field: 'frontWing', delta: 2 },
    { field: 'frontArb', delta: -2 },
    { field: 'rearArb', delta: 2 },
  ],
  oversteer: [
    { field: 'rearWing', delta: 2 },
    { field: 'rearArb', delta: -2 },
    { field: 'frontArb', delta: 2 },
  ],
  straights: [
    { field: 'rearWing', delta: -2 },
    { field: 'frontWing', delta: -1 },
  ],
  tyres: [
    { field: 'tyrePsi', delta: 1 },
    { field: 'rearArb', delta: -2 },
  ],
  braking: [
    { field: 'brakeBias', delta: 0.02 },
    { field: 'brakeBias', delta: -0.02 },
  ],
  general: [],
};

/** Read the driver's words for the kind of problem (keyword rules, like the voice intents). */
export function complaintKind(text: string): Complaint {
  const t = text.toLowerCase();
  if (/under ?steer|push(es|ing)? wide|won'?t turn|front (is )?(gone|washing|sliding)|runs? wide/.test(t)) return 'understeer';
  if (/over ?steer|loose|rear (is )?(gone|sliding|steps)|snap|spin/.test(t)) return 'oversteer';
  if (/straight|top speed|drag|slow on the|overtak/.test(t)) return 'straights';
  if (/tyre|tire|wear|overheat|degrad|graining/.test(t)) return 'tyres';
  if (/brak|lock|stopping|stability into/.test(t)) return 'braking';
  return 'general';
}

const keyOf = (s: Setup) => JSON.stringify(clampSetup(s));

function apply(s: Setup, m: Move): Setup {
  return clampSetup({ ...s, [m.field]: s[m.field] + m.delta });
}

/**
 * The next setup to try from the current best, given what was tried already. Returns null
 * when every sensible move has been tested.
 */
export function nextMove(best: Setup, complaint: Complaint, log: readonly Experiment[], tested: ReadonlySet<string>): Move | null {
  const candidates: Move[] = [];
  const last = log[log.length - 1];
  if (last && last.change) {
    const dir = Math.sign(last.change.to - last.change.from);
    const step = STEP[last.change.field];
    if (last.verdict.keep) candidates.push({ field: last.change.field, delta: dir * step });
    else candidates.push({ field: last.change.field, delta: -dir * Math.max(SETUP_FIELDS[last.change.field].step, step / 2) });
  }
  candidates.push(...FIRST[complaint], ...GENERAL);
  // Second pass: half steps, for fine tuning once the big moves are used up.
  for (const m of GENERAL) {
    const half = Math.max(SETUP_FIELDS[m.field].step, Math.abs(m.delta) / 2);
    candidates.push({ field: m.field, delta: Math.sign(m.delta) * half });
  }
  for (const m of candidates) {
    const s = apply(best, m);
    if (s[m.field] === best[m.field]) continue; // at the end of its range
    if (!tested.has(keyOf(s))) return m;
  }
  return null;
}

export { keyOf as setupKey, apply as applyMove };
