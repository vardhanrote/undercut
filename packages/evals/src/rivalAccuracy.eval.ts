/**
 * Rival prediction accuracy (PLAN.md §4): run simulated races headless and, at the start of
 * every lap, predict each rival's next stop from public timing data only (predict_rival_pit,
 * the Rival Analyst's tool and fallback). Then compare with when it really pitted. The AI
 * teams' strategists see their true tyre wear and read it with a per-team bias; the predictor
 * doesn't, so this measures how well a team can read its rivals from the outside.
 *
 * No model calls: pnpm --filter @undercut/evals run rival-accuracy
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AutoDriver } from '@undercut/sim';
import { TEAMS, TRACK_IDS, type TrackId } from '@undercut/data';
import { predictRivalPit } from '@/lib/agents/rivalAnalyst/tools';
import { DriveSession } from '@/lib/game/session';

const LAPS = 15;

interface Sample {
  race: string;
  code: string;
  lap: number;
  /** Predicted lap of the next stop, or null for no more stops. */
  predicted: number | null;
  actual: number | null;
}

function runRace(track: TrackId, teamId: string): Sample[] {
  const s = new DriveSession(track, teamId, LAPS);
  const ai = new AutoDriver(s.track, s.car.params);
  s.controlOverride = () => ai.control(s.car);
  s.input.onFirstInput?.();
  const n = s.race.cars.length;
  const code = (id: number) => s.teams[id]!.driver.code;
  const pitLaps: number[][] = Array.from({ length: n }, () => []);
  const seenLap = new Array<number>(n).fill(0);
  const wasInPit = new Array<boolean>(n).fill(false);
  const preds: { id: number; lap: number; predicted: number | null }[] = [];
  for (let f = 0; f < 60 * 60 * 40 && s.phase !== 'finished'; f++) {
    s.update(1 / 60);
    if (s.phase !== 'racing') continue;
    const playerLap = s.car.timing.lap;
    for (const c of s.race.cars) {
      if (c.id === 0) continue;
      if (c.pit && !wasInPit[c.id]) pitLaps[c.id]!.push(c.timing.lap);
      wasInPit[c.id] = c.pit !== null;
      // Predict at the start of each of the rival's laps, from the player's timing screen.
      if (c.timing.lap !== seenLap[c.id] && c.timing.lap >= 1 && c.timing.lap < LAPS && !c.pit && !c.finished) {
        seenLap[c.id] = c.timing.lap;
        const v = s.tacticalView();
        const entry = v.field.find((x) => x.code === code(c.id));
        if (!entry || playerLap < 1) continue;
        // The tool reads the race lap from the view: use the rival's own lap for its prediction.
        const p = predictRivalPit(entry, { ...v, lap: c.timing.lap });
        preds.push({ id: c.id, lap: c.timing.lap, predicted: p.pitInLaps === null ? null : c.timing.lap + p.pitInLaps - 1 });
      }
    }
  }
  return preds.map((p) => ({
    race: `${track}/${teamId}`,
    code: code(p.id),
    lap: p.lap,
    predicted: p.predicted,
    actual: pitLaps[p.id]!.find((l) => l >= p.lap) ?? null,
  }));
}

it('rival pit prediction accuracy', () => {
  const teams = TEAMS.slice(0, 4).map((t) => t.id);
  const samples: Sample[] = [];
  for (const track of TRACK_IDS) for (const team of teams) samples.push(...runRace(track, team));

  const hit = (x: Sample) => (x.actual === null ? x.predicted === null : x.predicted !== null && Math.abs(x.predicted - x.actual) <= 1);
  const soon = samples.filter((x) => x.actual !== null && x.actual - x.lap <= 2);
  const none = samples.filter((x) => x.actual === null);
  const summary = {
    races: TRACK_IDS.length * teams.length,
    laps: LAPS,
    samples: samples.length,
    stops: new Set(samples.filter((x) => x.actual !== null).map((x) => `${x.race}/${x.code}/${x.actual}`)).size,
    withinOneLap: Number((samples.filter(hit).length / samples.length).toFixed(3)),
    /** Of predictions made 0 to 2 laps before a real stop. */
    withinOneLapWhenStopIsNear: Number((soon.filter(hit).length / Math.max(1, soon.length)).toFixed(3)),
    /** Of predictions for rivals that never stopped again. */
    noStopRight: Number((none.filter(hit).length / Math.max(1, none.length)).toFixed(3)),
  };
  console.log(JSON.stringify(summary, null, 2));
  mkdirSync('results', { recursive: true });
  writeFileSync(`results/rival-accuracy-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify({ summary, samples }, null, 2));
  expect(samples.length).toBeGreaterThan(0);
  // Regression floors (31 Dec 2026: 89.7% and 83.9%).
  expect(summary.withinOneLap).toBeGreaterThanOrEqual(0.8);
  expect(summary.withinOneLapWhenStopIsNear).toBeGreaterThanOrEqual(0.75);
}, 30 * 60_000);
