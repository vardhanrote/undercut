import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { Callbacks } from '@langchain/core/callbacks/manager';
import { BASE_SETUP, setupDiff, type Setup, type SetupChange } from '@undercut/sim';
import { judge, type RunStats } from '@/lib/garage/stats';
import { applyMove, complaintKind, nextMove, setupKey } from '@/lib/garage/rules';
import { lean, type Experiment, type GarageReport } from '@/lib/garage/types';
import type { ModelGateway } from '../models';
import { STRATEGY_TIMEOUT_MS } from '../strategist/node';
import { SETUP_ENGINEER_PROMPT_V1, SETUP_REPORT_PROMPT_V1 } from './prompt';
import { GarageReportSchema, HypothesisSchema } from './schema';
import {
  acceptHypothesis,
  describeChange,
  fieldRanges,
  reportFallback,
  reportNumbersOk,
  cachedExperiment,
  type ExperimentCache,
  trackBrief,
  type GarageTrackId,
} from './tools';

/** Stop early once this many experiments in a row were reverted (after at least MIN_EXPERIMENTS). */
const STALE_RUN = 4;
const MIN_EXPERIMENTS = 6;

interface Pending {
  setup: Setup;
  change: SetupChange;
  why: string;
  expect: string;
  source: string;
}

export const GarageState = Annotation.Root({
  trackId: Annotation<GarageTrackId>(),
  complaint: Annotation<string>(),
  budget: Annotation<number>(),
  base: Annotation<Setup>(),
  best: Annotation<Setup>(),
  /** Full stats of the current best (with per-lap samples, for the critic). */
  bestStats: Annotation<RunStats>(),
  log: Annotation<Experiment[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  tested: Annotation<string[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  pending: Annotation<Pending | null>(),
  report: Annotation<{ report: GarageReport; source: string; gain: number } | null>(),
});
export type GarageStateType = typeof GarageState.State;

export interface GarageDeps {
  models: ModelGateway;
  /** Spend one model call from the visitor's budget; false = use the rules from here on. */
  spend: () => Promise<boolean>;
  /** Reuse finished experiments (same track and setup give the same result). */
  cache?: ExperimentCache | null;
  callbacks?: Callbacks;
}

const r3 = (x: number) => +x.toFixed(3);
function metrics(s: RunStats | Experiment['stats']) {
  return {
    stintPace: r3(s.stintPace),
    meanLap: r3(s.meanLap),
    sdLap: r3(s.sdLap),
    understeer: r3(s.understeer),
    understeerSlow: r3(s.understeerSlow),
    understeerFast: r3(s.understeerFast),
    topSpeedKph: Math.round(s.topSpeedKph),
    wearPerLap: +s.wearPerLap.toFixed(4),
    offs: s.offs,
  };
}

function logForModel(log: readonly Experiment[]) {
  return log
    .filter((e) => e.change)
    .map((e) => ({
      n: e.n,
      change: e.change,
      gainS: r3(e.verdict.gain),
      kept: e.verdict.keep,
      verdict: e.verdict.reason,
      understeer: r3(e.stats.understeer),
      topSpeedKph: Math.round(e.stats.topSpeedKph),
    }));
}

/**
 * The garage: the Setup Engineer proposes one change at a time, the simulator tests it
 * (3 seeds x 5 laps), the critic keeps it only if the gain clears the noise, and the loop
 * runs until the budget is spent or nothing more helps. Then the engineer writes the report.
 *
 *   START -> baseline -> hypothesis -> experiment -> (hypothesis | writeReport) -> END
 */
export function buildGarage({ models, spend, cache = null, callbacks }: GarageDeps) {
  let useModel = models.available;

  async function baseline(s: GarageStateType) {
    const stats = await cachedExperiment(cache, s.trackId, s.base);
    const exp: Experiment = {
      n: 0,
      change: null,
      setup: s.base,
      why: 'Baseline: the car as it comes, to measure the noise and the starting balance.',
      expect: '',
      source: 'rules',
      stats: lean(stats),
      verdict: { keep: true, gain: 0, se: 0, reason: 'baseline' },
    };
    return { best: s.base, bestStats: stats, log: [exp], tested: [setupKey(s.base)] };
  }

  async function hypothesis(s: GarageStateType) {
    const tested = new Set(s.tested);
    if (useModel && (await spend())) {
      try {
        const r = await models.structured({
          job: 'reasoning',
          schema: HypothesisSchema,
          system: SETUP_ENGINEER_PROMPT_V1,
          user: JSON.stringify({
            circuit: trackBrief(s.trackId),
            complaint: s.complaint,
            experimentsLeft: s.budget - (s.log.length - 1),
            best: s.best,
            ranges: fieldRanges(),
            bestResults: metrics(s.bestStats),
            log: logForModel(s.log),
          }),
          timeoutMs: STRATEGY_TIMEOUT_MS,
          runName: 'setupEngineer',
          callbacks,
        });
        const ok = acceptHypothesis(r.value, s.best, tested);
        if (ok) return { pending: { ...ok, why: r.value.why, expect: r.value.expect, source: r.model } };
      } catch {
        // timeout, malformed output or quota: fall through to the rules
      }
    } else {
      useModel = false;
    }
    const move = nextMove(s.best, complaintKind(s.complaint), s.log, tested);
    if (!move) return { pending: null };
    const setup = applyMove(s.best, move);
    const change = setupDiff(s.best, setup)[0]!;
    return {
      pending: {
        setup,
        change,
        why: `Rules: ${describeChange(change)}, the next untested move for "${complaintKind(s.complaint)}".`,
        expect: '',
        source: 'rules',
      },
    };
  }

  async function experiment(s: GarageStateType) {
    const p = s.pending!;
    const n = s.log.length;
    const stats = await cachedExperiment(cache, s.trackId, p.setup);
    const verdict = judge(s.bestStats, stats);
    const exp: Experiment = { n, change: p.change, setup: p.setup, why: p.why, expect: p.expect, source: p.source, stats: lean(stats), verdict };
    return {
      log: [exp],
      tested: [setupKey(p.setup)],
      pending: null,
      ...(verdict.keep ? { best: p.setup, bestStats: stats } : {}),
    };
  }

  function next(s: GarageStateType): 'hypothesis' | 'writeReport' {
    const done = s.log.length - 1;
    if (done >= s.budget) return 'writeReport';
    const tail = s.log.slice(-STALE_RUN);
    if (done >= MIN_EXPERIMENTS && tail.length === STALE_RUN && tail.every((e) => e.change && !e.verdict.keep)) return 'writeReport';
    return 'hypothesis';
  }

  async function report(s: GarageStateType) {
    const baseStats = s.log[0]!.stats;
    const gain = Math.max(0, baseStats.stintPace - s.bestStats.stintPace);
    const brief = trackBrief(s.trackId);
    const fallback = reportFallback(brief.name, s.base, s.best, gain, s.log);
    const facts = {
      circuit: brief,
      complaint: s.complaint,
      base: s.base,
      final: s.best,
      changes: setupDiff(s.base, s.best),
      gainPerLapS: +gain.toFixed(2),
      baseResults: metrics(baseStats),
      finalResults: metrics(s.bestStats),
      log: logForModel(s.log),
    };
    if (useModel && (await spend())) {
      try {
        const r = await models.structured({
          job: 'reasoning',
          schema: GarageReportSchema,
          system: SETUP_REPORT_PROMPT_V1,
          user: JSON.stringify(facts),
          timeoutMs: STRATEGY_TIMEOUT_MS,
          runName: 'setupReport',
          callbacks,
        });
        if (reportNumbersOk(r.value, facts)) return { report: { report: r.value, source: r.model, gain } };
      } catch {
        // fall back below
      }
    }
    return { report: { report: fallback, source: 'rules', gain } };
  }

  return new StateGraph(GarageState)
    .addNode('baseline', baseline)
    .addNode('hypothesis', hypothesis)
    .addNode('experiment', experiment)
    .addNode('writeReport', report)
    .addEdge(START, 'baseline')
    .addEdge('baseline', 'hypothesis')
    .addConditionalEdges('hypothesis', (s: GarageStateType) => (s.pending ? 'experiment' : 'writeReport'), ['experiment', 'writeReport'])
    .addConditionalEdges('experiment', next, ['hypothesis', 'writeReport'])
    .addEdge('writeReport', END)
    .compile();
}

export function garageInput(trackId: GarageTrackId, complaint: string, budget: number) {
  return { trackId, complaint, budget, base: BASE_SETUP, best: BASE_SETUP, pending: null, report: null };
}

/** Enough graph steps for a full budget: two per experiment plus baseline and report. */
export const GARAGE_RECURSION_LIMIT = 40;
