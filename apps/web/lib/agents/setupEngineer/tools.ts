import { TRACKS } from '@undercut/data';
import {
  DEFAULT_CAR,
  SETUP_FIELDS,
  SETUP_FIELD_IDS,
  Track,
  buildSpeedProfile,
  clampSetup,
  setupDiff,
  testRun,
  type Setup,
  type SetupChange,
} from '@undercut/sim';
import { summariseRuns, type RunStats } from '@/lib/garage/stats';
import { setupKey } from '@/lib/garage/rules';
import type { Experiment, GarageReport } from '@/lib/garage/types';
import type { Hypothesis } from './schema';

export type GarageTrackId = 'monza' | 'bahrain';

/** Each experiment: 3 seeds x 5 flying laps. About 2 s of simulation. */
export const SEEDS_PER_RUN = 3;
export const LAPS_PER_RUN = 5;
/** Light wear on the test runs; the stint maths scales it to the race's wear (WEAR_SCALE in the game). */
export const RUN_WEAR_SCALE = 1;
export const RACE_WEAR_SCALE = 4;

const tracks = new Map<GarageTrackId, Track>();
export function garageTrack(id: GarageTrackId): Track {
  let t = tracks.get(id);
  if (!t) {
    t = new Track(TRACKS[id]);
    tracks.set(id, t);
  }
  return t;
}

/** Seeds come from the setup itself: every setup gets its own driver noise (so the noise is real), and the same setup always gives the same result (so results can be cached). */
function seedFor(setup: Setup): number {
  let h = 2166136261;
  for (const ch of setupKey(setup)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h % 1_000_000) * 10;
}

/** Run a setup on the test driver over several seeds. */
export function runExperiment(trackId: GarageTrackId, setup: Setup): RunStats {
  const track = garageTrack(trackId);
  const seed = seedFor(setup);
  const runs = Array.from({ length: SEEDS_PER_RUN }, (_, k) =>
    testRun(track, setup, { seed: seed + k, laps: LAPS_PER_RUN, wearScale: RUN_WEAR_SCALE }),
  );
  return summariseRuns(runs, RACE_WEAR_SCALE / RUN_WEAR_SCALE);
}

/** Where finished experiments are kept (Redis in production, memory in development). */
export interface ExperimentCache {
  get(key: string): Promise<RunStats | null>;
  set(key: string, stats: RunStats): Promise<void>;
}

export function cacheKey(trackId: GarageTrackId, setup: Setup): string {
  return `undercut:garage:v1:${trackId}:${setupKey(setup)}`;
}

/** Run, or reuse a cached result for the same track and setup. */
export async function cachedExperiment(cache: ExperimentCache | null, trackId: GarageTrackId, setup: Setup): Promise<RunStats> {
  const key = cacheKey(trackId, setup);
  const hit = cache ? await cache.get(key).catch(() => null) : null;
  if (hit) return hit;
  const stats = runExperiment(trackId, setup);
  await cache?.set(key, stats).catch(() => undefined);
  return stats;
}

/** What the engineer knows about the circuit: length, corners, how much of the lap is flat out. */
export function trackBrief(trackId: GarageTrackId) {
  const t = garageTrack(trackId);
  const v = buildSpeedProfile(t, DEFAULT_CAR);
  let flat = 0;
  let slowCorners = 0;
  for (let i = 0; i < v.length; i++) if (v[i]! >= 80) flat++;
  for (const c of t.data.corners) if (t.sampleArray(v, c.s) * 3.6 < 150) slowCorners++;
  return {
    name: t.data.name,
    lengthM: Math.round(t.length),
    corners: t.data.corners.length,
    slowCorners,
    flatOutShare: +(flat / v.length).toFixed(2),
  };
}

export function fieldRanges() {
  return Object.fromEntries(SETUP_FIELD_IDS.map((f) => [f, { min: SETUP_FIELDS[f].min, max: SETUP_FIELDS[f].max, step: SETUP_FIELDS[f].step }]));
}

/**
 * Guard rail for the model's hypothesis: exactly one known setting, inside its range, an
 * actual change, and not a setup already tested. Returns null when it fails any of these.
 */
export function acceptHypothesis(h: Hypothesis, best: Setup, tested: ReadonlySet<string>): { setup: Setup; change: SetupChange } | null {
  const setup = clampSetup({ ...best, [h.field]: h.to });
  const spec = SETUP_FIELDS[h.field];
  if (h.to < spec.min - 1e-9 || h.to > spec.max + 1e-9) return null;
  const diff = setupDiff(best, setup);
  if (diff.length !== 1) return null;
  if (tested.has(setupKey(setup))) return null;
  return { setup, change: diff[0]! };
}

const fmt = (field: SetupChange['field'], v: number) => {
  const u = SETUP_FIELDS[field].unit;
  if (u === '%') return `${Math.round(v * 100)}%`;
  if (u === 'psi') return `${v.toFixed(1)} psi`;
  return `${v}`;
};

export function describeChange(c: SetupChange): string {
  return `${SETUP_FIELDS[c.field].label} ${fmt(c.field, c.from)} to ${fmt(c.field, c.to)}`;
}

/** The rule-based report: always correct, a little plain. */
export function reportFallback(trackName: string, base: Setup, best: Setup, gain: number, log: readonly Experiment[]): GarageReport {
  const changes = setupDiff(base, best);
  const tried = log.filter((e) => e.change);
  const kept = tried.filter((e) => e.verdict.keep).length;
  if (!changes.length) {
    return {
      headline: `The base setup held up at ${trackName}`,
      paragraphs: [
        `${tried.length} experiments, none faster by more than the lap-to-lap noise, so the car stays on the base setup.`,
      ],
    };
  }
  return {
    headline: `${gain.toFixed(2)} s a lap faster at ${trackName}`,
    paragraphs: [
      `Final setup: ${changes.map(describeChange).join(', ')}.`,
      `${tried.length} experiments, ${kept} kept. Every kept change beat the lap-to-lap noise by at least two standard errors over a 12-lap stint.`,
    ],
  };
}

/** Every number in the report must come from the input (rounded); otherwise it was invented. */
export function reportNumbersOk(report: GarageReport, facts: unknown): boolean {
  const known = new Set<string>();
  const add = (x: number) => {
    for (const d of [0, 1, 2]) known.add(x.toFixed(d));
    if (Math.abs(x) < 1) known.add(Math.round(x * 100).toString()); // 0.56 written as 56%
  };
  const walk = (v: unknown) => {
    if (typeof v === 'number') add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(facts);
  for (let i = 0; i <= 12; i++) add(i); // small counts and "one change" are fine
  const text = [report.headline, ...report.paragraphs].join(' ');
  const nums = text.match(/\d+(\.\d+)?/g) ?? [];
  return nums.every((n) => known.has(n) || known.has(Number(n).toString()));
}
