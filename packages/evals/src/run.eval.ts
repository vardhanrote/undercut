/**
 * Live eval runner: every scenario of the chosen suite against the real pit crew, N runs
 * each (the models sample, so one run proves little). Scores are pass rates; failures are
 * listed by check. Uses model quota: run it when a prompt or model changes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { engineerSpeak } from '@/lib/agents/engineer/node';
import { raceFacts } from '@/lib/agents/engineer/tools';
import { buildPitCrew } from '@/lib/agents/graph';
import { createGateway, modelName } from '@/lib/agents/models';
import type { CrewStateType } from '@/lib/agents/state';
import { computeFeatures } from '@/lib/tactical/features';
import { checkLine, type Line } from './checks';
import type { EngineerScenario } from './scenario';

declare global {
  interface ImportMeta {
    /** Vite's build-time glob import (Vitest runs on Vite). */
    glob<T>(pattern: string, options: { eager: true }): Record<string, T>;
  }
}

const SUITES: Record<string, Record<string, { default: EngineerScenario }>> = {
  engineer: import.meta.glob('../scenarios/engineer/*.ts', { eager: true }),
};

const suite = process.env.EVAL_SUITE ?? 'engineer';
const runs = Math.max(1, Number(process.env.EVAL_RUNS ?? 3));
const only = process.env.EVAL_ONLY ?? '';
const minScore = Number(process.env.EVAL_MIN ?? 0);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const numbersIn = (x: unknown) => (JSON.stringify(x ?? '').match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).map(Math.abs);

interface RunResult {
  text: string | null;
  priority: string | null;
  source: string;
  failures: string[];
  ms: number;
}

it(`${suite} eval`, async () => {
  const files = SUITES[suite];
  if (!files) throw new Error(`No eval suite "${suite}". Suites: ${Object.keys(SUITES).join(', ')}`);
  const gw = createGateway();
  if (!gw.available) throw new Error('No model keys: run `vercel env pull apps/web/.env.local` first.');
  const scenarios = Object.values(files)
    .map((m) => m.default)
    .filter((s) => !only || s.id.includes(only))
    .sort((a, b) => a.id.localeCompare(b.id));
  const crew = buildPitCrew(gw);
  const results: { id: string; why: string; runs: RunResult[] }[] = [];

  for (const s of scenarios) {
    const out: RunResult[] = [];
    for (let r = 0; r < runs; r++) {
      const features = computeFeatures(s.view);
      const state: CrewStateType = {
        event: { type: s.event.type, priority: s.event.priority, key: `${s.id}-${r}`, at: s.view.raceTimeS, detail: s.event.detail ?? {} },
        view: s.view,
        features,
        consult: [],
        reports: s.reports ?? {},
        thoughts: [],
        radio: null,
      };
      const t0 = Date.now();
      const end = s.reports ? { ...state, ...(await engineerSpeak(gw)(state, {})) } : ((await crew.invoke(state)) as CrewStateType);
      const radio = end.radio ?? null;
      const engineer = (end.thoughts ?? []).filter((t) => t.agent === 'engineer').pop();
      const input = [
        ...numbersIn(raceFacts(s.view, features)),
        ...numbersIn(s.event.detail),
        ...numbersIn(end.reports),
        ...numbersIn([s.view.position, s.view.lap, s.view.totalLaps, s.view.carCount, s.view.pitLossS, s.view.totalLaps - s.view.lap, s.view.totalLaps - s.view.lap + 1]),
      ];
      const eventCodes = [s.event.detail?.code, s.event.detail?.with].filter((c): c is string => typeof c === 'string');
      const line: Line | null = radio ? { text: radio.text, priority: radio.priority } : null;
      const { failures } = checkLine(line, s.expect, { view: s.view, inputNumbers: input, eventCodes });
      out.push({ text: radio?.text ?? null, priority: radio?.priority ?? null, source: engineer?.source ?? 'rules', failures, ms: Date.now() - t0 });
      await pause(400);
    }
    results.push({ id: s.id, why: s.why, runs: out });
  }

  // Report.
  const total = results.reduce((n, r) => n + r.runs.length, 0);
  const passed = results.reduce((n, r) => n + r.runs.filter((x) => x.failures.length === 0).length, 0);
  const byModel = results.reduce((n, r) => n + r.runs.filter((x) => x.source !== 'rules').length, 0);
  const lines = [`\n${suite} eval: ${passed}/${total} passed (${Math.round((100 * passed) / total)}%), ${byModel}/${total} lines from a model`];
  lines.push(`models: groq ${modelName('groq')}, gemini ${modelName('gemini')}; ${runs} run(s) per scenario\n`);
  for (const r of results) {
    const ok = r.runs.filter((x) => x.failures.length === 0).length;
    lines.push(`${ok === r.runs.length ? 'PASS' : 'FAIL'} ${ok}/${r.runs.length}  ${r.id}`);
    for (const x of r.runs) lines.push(`      ${x.failures.length ? '✗' : '✓'} [${x.source}, ${x.ms} ms] ${x.text === null ? '(silent)' : `"${x.text}" (${x.priority})`}${x.failures.length ? `  → ${x.failures.join(', ')}` : ''}`);
  }
  console.log(lines.join('\n'));
  mkdirSync('results', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(`results/${suite}-${stamp}.json`, JSON.stringify({ suite, runs, passed, total, models: { groq: modelName('groq'), gemini: modelName('gemini') }, results }, null, 2));
  expect(passed / total).toBeGreaterThanOrEqual(minScore);
});
