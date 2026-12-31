/**
 * Garage eval (PLAN.md §4): run the Setup Engineer on fixed complaints, then check its final
 * setup against the base on HELD-OUT seeds (seeds the tuning never saw), so the gain is not
 * just the noise the critic happened to accept. Reports mean ± standard deviation of the gain.
 *
 * Runs on the rules (no model calls): pnpm --filter @undercut/evals run garage
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BASE_SETUP, setupDiff, testRun, type Setup } from '@undercut/sim';
import { NO_MODELS } from '@/lib/agents/models';
import { buildGarage, garageInput, GARAGE_RECURSION_LIMIT, type GarageStateType } from '@/lib/agents/setupEngineer/node';
import { garageTrack, LAPS_PER_RUN, RACE_WEAR_SCALE, RUN_WEAR_SCALE, type GarageTrackId } from '@/lib/agents/setupEngineer/tools';
import { summariseRuns } from '@/lib/garage/stats';

const CASES: { track: GarageTrackId; complaint: string }[] = [
  { track: 'monza', complaint: 'understeer in the chicanes' },
  { track: 'monza', complaint: 'slow on the straights' },
  { track: 'monza', complaint: 'just make it faster' },
  { track: 'bahrain', complaint: 'understeer in slow corners' },
  { track: 'bahrain', complaint: 'tyres wear out too fast' },
  { track: 'bahrain', complaint: 'just make it faster' },
];
/** Held-out seeds: far from the setup-hashed seeds the garage itself uses. */
const HELD_OUT = Array.from({ length: 6 }, (_, k) => 9_000_001 + k * 7);

function pace(track: GarageTrackId, setup: Setup, seed: number): number {
  const run = testRun(garageTrack(track), setup, { seed, laps: LAPS_PER_RUN, wearScale: RUN_WEAR_SCALE });
  return summariseRuns([run], RACE_WEAR_SCALE / RUN_WEAR_SCALE).stintPace;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => Math.sqrt(xs.reduce((a, b) => a + (b - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1));

it('the garage finds setups that are faster on seeds it never saw', async () => {
  const rows = [];
  for (const c of CASES) {
    const g = buildGarage({ models: NO_MODELS, spend: async () => true });
    const t0 = performance.now();
    const s = (await g.invoke(garageInput(c.track, c.complaint, 12), { recursionLimit: GARAGE_RECURSION_LIMIT })) as GarageStateType;
    const gains = HELD_OUT.map((seed) => pace(c.track, BASE_SETUP, seed) - pace(c.track, s.best, seed));
    const row = {
      ...c,
      experiments: s.log.length - 1,
      changes: setupDiff(BASE_SETUP, s.best),
      claimedGainS: Number((s.log[0]!.stats.stintPace - s.bestStats!.stintPace).toFixed(3)),
      heldOutGainS: Number(mean(gains).toFixed(3)),
      heldOutSdS: Number(sd(gains).toFixed(3)),
      seconds: Math.round((performance.now() - t0) / 1000),
    };
    console.log(`${c.track} "${c.complaint}": ${row.experiments} experiments, claimed ${row.claimedGainS} s, held-out ${row.heldOutGainS} ± ${row.heldOutSdS} s (${row.seconds} s)`);
    rows.push(row);
  }
  const all = rows.map((r) => r.heldOutGainS);
  const summary = { meanGainS: Number(mean(all).toFixed(3)), sdGainS: Number(sd(all).toFixed(3)), worstGainS: Math.min(...all) };
  console.log(`Held-out gain over ${rows.length} sessions: ${summary.meanGainS} ± ${summary.sdGainS} s a lap (worst ${summary.worstGainS} s)`);
  mkdirSync('results', { recursive: true });
  writeFileSync(`results/garage-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify({ summary, rows }, null, 2));
  // A kept setup should never be slower than the base on fresh seeds.
  expect(summary.worstGainS).toBeGreaterThan(-0.02);
  expect(summary.meanGainS).toBeGreaterThan(0.1);
});
