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
import { rivalAnalystNode } from '@/lib/agents/rivalAnalyst/node';
import { drivingCoachNode } from '@/lib/agents/drivingCoach/node';
import { geminiEmbedder, retrieve, ruleOnIncidents } from '@/lib/agents/steward/node';
import { describeIncident } from '@/lib/steward/search';
import { checkCoach, checkLine, checkRival, checkSteward, type Line } from './checks';
import type { CoachScenario, EngineerScenario, RivalScenario, StewardScenario } from './scenario';

declare global {
  interface ImportMeta {
    /** Vite's build-time glob import (Vitest runs on Vite). */
    glob<T>(pattern: string, options: { eager: true }): Record<string, T>;
  }
}

const SUITES: Record<string, Record<string, { default: EngineerScenario | RivalScenario | CoachScenario | StewardScenario }>> = {
  engineer: import.meta.glob('../scenarios/engineer/*.ts', { eager: true }),
  rival: import.meta.glob('../scenarios/rival/*.ts', { eager: true }),
  coach: import.meta.glob('../scenarios/coach/*.ts', { eager: true }),
  steward: import.meta.glob('../scenarios/steward/*.ts', { eager: true }),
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
  /** Steward only: did search alone (before the rules' articles are added) find the scenario's articles? */
  const recall = { embeddings: 0, keywords: 0, n: 0 };

  for (const s of scenarios) {
    const out: RunResult[] = [];
    if (suite === 'coach') {
      const cs = s as CoachScenario;
      const node = drivingCoachNode(gw);
      for (let r = 0; r < runs; r++) {
        const t0 = Date.now();
        const state: CrewStateType = {
          event: { type: 'lap', priority: 'info', key: `${cs.id}-${r}`, at: cs.view.raceTimeS, detail: { lap: cs.view.lap } },
          view: cs.view,
          features: computeFeatures(cs.view),
          consult: [],
          reports: {},
          thoughts: [],
          radio: null,
        };
        const res = await node(state, {});
        const rep = res.reports!.drivingCoach!;
        out.push({ text: rep.tip ? rep.tip.text : null, priority: rep.tip ? `${rep.tip.corner} ${rep.tip.fix} ${rep.tip.amount}` : 'no tip', source: res.thoughts?.[0]?.source ?? 'rules', failures: checkCoach(rep, cs.expect), ms: Date.now() - t0 });
        await pause(400);
      }
      results.push({ id: s.id, why: s.why, runs: out });
      continue;
    }
    if (suite === 'steward') {
      const ss = s as StewardScenario;
      const desc = [describeIncident(ss.incident)];
      const embed = geminiEmbedder(process.env.GOOGLE_API_KEY);
      const byEmb = await retrieve(desc, embed);
      const byKw = await retrieve(desc, null);
      const hit = (found: { id: string }[]) => ss.expect.articles.filter((a) => found.some((f) => f.id === a)).length / ss.expect.articles.length;
      if (byEmb.method === 'embeddings') recall.embeddings += hit(byEmb.articles[0]!);
      recall.keywords += hit(byKw.articles[0]!);
      recall.n++;
      for (let r = 0; r < runs; r++) {
        const t0 = Date.now();
        const res = await ruleOnIncidents(gw, [ss.incident], embed);
        const rul = res.rulings[0]!;
        out.push({ text: rul.reasoning, priority: `${rul.verdict} ${rul.guilty ?? '-'} [${rul.articles.join(', ')}]`, source: rul.source, failures: checkSteward(rul, ss.expect), ms: Date.now() - t0 });
        await pause(400);
      }
      results.push({ id: s.id, why: s.why, runs: out });
      continue;
    }
    if (suite === 'rival') {
      const rs = s as RivalScenario;
      const node = rivalAnalystNode(gw);
      for (let r = 0; r < runs; r++) {
        const t0 = Date.now();
        const state: CrewStateType = {
          event: { type: rs.event.type, priority: rs.event.priority, key: `${rs.id}-${r}`, at: rs.view.raceTimeS, detail: rs.event.detail ?? {} },
          view: rs.view,
          features: computeFeatures(rs.view),
          consult: [],
          reports: {},
          thoughts: [],
          radio: null,
        };
        const res = await node(state, {});
        const rep = res.reports!.rivalAnalyst!;
        const text = `${rep.summary} | ${rep.predictions.map((p) => `${p.code}:${p.pitInLaps ?? '-'}`).join(' ')}`;
        out.push({ text, priority: rep.watch ? `${rep.watch.code} ${rep.watch.kind}` : 'no watch', source: res.thoughts?.[0]?.source ?? 'rules', failures: checkRival(rep, rs.expect), ms: Date.now() - t0 });
        await pause(400);
      }
      results.push({ id: s.id, why: s.why, runs: out });
      continue;
    }
    const es = s as EngineerScenario;
    for (let r = 0; r < runs; r++) {
      const features = computeFeatures(es.view);
      const state: CrewStateType = {
        event: { type: es.event.type, priority: es.event.priority, key: `${es.id}-${r}`, at: es.view.raceTimeS, detail: es.event.detail ?? {} },
        view: es.view,
        features,
        consult: [],
        reports: es.reports ?? {},
        thoughts: [],
        radio: null,
      };
      const t0 = Date.now();
      const end = es.reports ? { ...state, ...(await engineerSpeak(gw)(state, {})) } : ((await crew.invoke(state)) as CrewStateType);
      const radio = end.radio ?? null;
      const engineer = (end.thoughts ?? []).filter((t) => t.agent === 'engineer').pop();
      const input = [
        ...numbersIn(raceFacts(es.view, features)),
        ...numbersIn(es.event.detail),
        ...numbersIn(end.reports),
        ...numbersIn([es.view.position, es.view.lap, es.view.totalLaps, es.view.carCount, es.view.pitLossS, es.view.totalLaps - es.view.lap, es.view.totalLaps - es.view.lap + 1]),
      ];
      const eventCodes = [es.event.detail?.code, es.event.detail?.with].filter((c): c is string => typeof c === 'string');
      const line: Line | null = radio ? { text: radio.text, priority: radio.priority } : null;
      const { failures } = checkLine(line, es.expect, { view: es.view, inputNumbers: input, eventCodes });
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
  if (recall.n) lines.push(`\nretrieval recall@4 (expected articles found by search alone): embeddings ${Math.round((100 * recall.embeddings) / recall.n)}%, keywords ${Math.round((100 * recall.keywords) / recall.n)}%`);
  console.log(lines.join('\n'));
  mkdirSync('results', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(`results/${suite}-${stamp}.json`, JSON.stringify({ suite, runs, passed, total, models: { groq: modelName('groq'), gemini: modelName('gemini') }, ...(recall.n ? { recall } : {}), results }, null, 2));
  expect(passed / total).toBeGreaterThanOrEqual(minScore);
});
