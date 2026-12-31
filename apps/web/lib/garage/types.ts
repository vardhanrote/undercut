/**
 * Garage data shared by the server graph, the stream and the page (pure, browser-safe).
 */
import type { Setup, SetupChange } from '@undercut/sim';
import type { RunStats, Verdict } from './stats';

/** Lean stats for the wire: the per-lap arrays stay on the server except lap times. */
export type RunSummary = Omit<RunStats, 'samples'>;

export interface Experiment {
  n: number;
  /** null for the baseline run. */
  change: SetupChange | null;
  setup: Setup;
  /** Why the engineer tried it, and what it expected. */
  why: string;
  expect: string;
  /** 'rules' or the model's name. */
  source: string;
  stats: RunSummary;
  verdict: Verdict;
}

export interface GarageReport {
  headline: string;
  paragraphs: string[];
}

export type GarageStreamEvent =
  | { type: 'start'; track: string; complaint: string; setup: Setup; seeds: number; laps: number }
  | { type: 'thinking'; n: number }
  | { type: 'hypothesis'; n: number; change: SetupChange; why: string; expect: string; source: string }
  | { type: 'experiment'; experiment: Experiment; best: Setup }
  | { type: 'report'; report: GarageReport; source: string; best: Setup; base: Setup; gain: number }
  | { type: 'done'; mode: 'agents' | 'basic'; reason?: 'no-keys' | 'session' | 'daily'; ms: number }
  | { type: 'error'; message: string };

export function lean(s: RunStats): RunSummary {
  const { samples: _samples, ...rest } = s;
  return rest;
}
