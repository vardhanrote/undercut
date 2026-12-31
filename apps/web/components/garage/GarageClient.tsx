'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { TRACKS } from '@undercut/data';
import { BASE_SETUP, SETUP_FIELDS, setupDiff, type Setup, type SetupChange } from '@undercut/sim';
import { sessionId } from '@/lib/game/radio';
import { loadRaceSetup, saveRaceSetup } from '@/lib/garage/saved';
import type { Experiment, GarageReport, GarageStreamEvent } from '@/lib/garage/types';
import { ExperimentChart } from './ExperimentChart';
import { SetupSheet, formatSetting } from './SetupSheet';

const GarageStage = dynamic(() => import('./GarageStage'), { ssr: false });

type TrackId = 'monza' | 'bahrain';
const GARAGE_TRACKS: TrackId[] = ['monza', 'bahrain'];
const BUDGET = 12;

const COMPLAINTS = [
  'Understeer in the fast corners',
  'Slow on the straights',
  'The rear is loose on exit',
  'The tyres go off too quickly',
  'Just find me lap time',
];

type Phase = 'brief' | 'running' | 'done';

interface Pending {
  n: number;
  change: SetupChange;
  why: string;
  source: string;
}

const describe = (c: SetupChange) =>
  `${SETUP_FIELDS[c.field].label} ${formatSetting(c.field, c.from)} → ${formatSetting(c.field, c.to)}`;

/** A gain as a lap-time delta: faster is negative, like a timing screen. */
const lapDelta = (gain: number) => (Math.abs(gain) < 0.005 ? '0.00 s' : `${gain > 0 ? '−' : '+'}${Math.abs(gain).toFixed(2)} s`);

const sourceName = (s: string) => (s === 'rules' ? 'Rules' : s.startsWith('gemini') ? 'Gemini' : s.startsWith('groq') ? 'Groq' : s.split(':')[0]!);

/** The garage: brief the Setup Engineer, then watch it run experiments on the car. */
export function GarageClient() {
  const router = useRouter();
  const [trackId, setTrackId] = useState<TrackId>('monza');
  const [complaint, setComplaint] = useState(COMPLAINTS[0]!);
  const [phase, setPhase] = useState<Phase>('brief');
  const [log, setLog] = useState<Experiment[]>([]);
  const [best, setBest] = useState<Setup>(BASE_SETUP);
  const [pending, setPending] = useState<Pending | null>(null);
  const [thinking, setThinking] = useState<number | null>(null);
  const [report, setReport] = useState<{ report: GarageReport; source: string; gain: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'agents' | 'basic' | null>(null);
  const [saved, setSaved] = useState<Setup | null>(null);
  const [reduce, setReduce] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    setReduce(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    return () => abort.current?.abort();
  }, []);
  useEffect(() => {
    setSaved(loadRaceSetup(trackId));
  }, [trackId]);

  const onCar: Setup = pending ? { ...best, [pending.change.field]: pending.change.to } : best;

  async function start() {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setPhase('running');
    setLog([]);
    setBest(BASE_SETUP);
    setPending(null);
    setThinking(null);
    setReport(null);
    setNotice(null);
    setMode(null);
    try {
      const res = await fetch('/api/garage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sessionId(), trackId, complaint, budget: BUDGET }),
        signal: ctl.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setNotice(body?.error ?? `The garage didn't answer (${res.status}).`);
        setPhase('brief');
        return;
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let cut: number;
        while ((cut = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const data = frame.split('\n').find((l) => l.startsWith('data: '));
          if (data) onEvent(JSON.parse(data.slice(6)) as GarageStreamEvent);
        }
      }
    } catch {
      if (!ctl.signal.aborted) setNotice('Lost the connection to the garage.');
    }
    setPending(null);
    setThinking(null);
    setPhase('done');
  }

  function onEvent(e: GarageStreamEvent) {
    switch (e.type) {
      case 'start':
        setThinking(0);
        break;
      case 'thinking':
        setThinking(e.n);
        break;
      case 'hypothesis':
        setThinking(null);
        setPending({ n: e.n, change: e.change, why: e.why, source: e.source });
        break;
      case 'experiment':
        setPending(null);
        setThinking(null);
        setLog((l) => [...l, e.experiment]);
        setBest(e.best);
        break;
      case 'report':
        setThinking(null);
        setReport({ report: e.report, source: e.source, gain: e.gain });
        setBest(e.best);
        break;
      case 'done':
        setMode(e.mode);
        break;
      case 'error':
        setNotice(`The session stopped early: ${e.message}`);
        break;
    }
  }

  function stop() {
    abort.current?.abort();
    setPhase('done');
  }

  function raceWithIt() {
    saveRaceSetup(trackId, best);
    router.push(`/race/${trackId}`);
  }

  const running = phase === 'running';
  const nextN = pending?.n ?? thinking;
  const changes = setupDiff(BASE_SETUP, best);
  const status = pending
    ? `On track: ${describe(pending.change)}`
    : thinking === 0
      ? 'Baseline run: 3 drivers x 5 laps on the base setup'
      : thinking !== null
        ? 'The engineer is reading the data'
        : null;

  return (
    <div className="grid min-h-0 flex-1 gap-6 px-6 pb-10 md:px-10 lg:grid-cols-[minmax(320px,4fr)_8fr] lg:gap-10">
      <section className="flex flex-col gap-6" aria-label="Brief">
        <div>
          <h1 className="display text-5xl md:text-7xl">Garage</h1>
          <p className="mt-3 max-w-[46ch] font-timing text-base text-smoke">
            Tell the setup engineer what the car is doing. It changes one setting at a time, sends the test driver out for 15
            laps, and keeps a change only if the gain beats the lap-to-lap noise.
          </p>
        </div>

        <fieldset disabled={running} className="flex flex-col gap-4 disabled:opacity-60">
          <div>
            <legend className="mb-1.5 font-timing text-sm text-smoke">Circuit</legend>
            <div className="flex gap-1" role="radiogroup" aria-label="Circuit">
              {GARAGE_TRACKS.map((id) => {
                const on = id === trackId;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setTrackId(id)}
                    className={`px-4 py-1.5 font-timing text-lg font-semibold transition-colors duration-[var(--dur-wipe)] ${
                      on ? 'bg-red text-paper' : 'bg-asphalt text-signal hover:bg-graphite/60'
                    }`}
                  >
                    {TRACKS[id].country}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label htmlFor="complaint" className="mb-1.5 block font-timing text-sm text-smoke">
              What the driver says
            </label>
            <input
              id="complaint"
              value={complaint}
              maxLength={200}
              onChange={(e) => setComplaint(e.target.value)}
              className="w-full border-b-2 border-graphite bg-asphalt px-3 py-2 font-timing text-lg text-signal outline-none focus:border-red"
            />
            <div className="mt-2 flex flex-wrap gap-1">
              {COMPLAINTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setComplaint(c)}
                  className={`px-2.5 py-1 font-timing text-sm transition-colors duration-[var(--dur-wipe)] ${
                    c === complaint ? 'bg-tarmac text-paper' : 'bg-asphalt text-smoke hover:text-signal'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          {running ? (
            <button
              type="button"
              onClick={stop}
              className="speed-cut inline-flex h-14 items-center bg-tarmac pl-8 pr-12 font-timing text-xl font-semibold text-paper"
            >
              Stop the session
            </button>
          ) : (
            <button
              type="button"
              onClick={start}
              disabled={complaint.trim().length < 3}
              className="speed-cut inline-flex h-14 items-center bg-red pl-8 pr-12 font-timing text-xl font-semibold text-paper transition-[filter] duration-[var(--dur-wipe)] hover:brightness-110 disabled:opacity-50"
            >
              {phase === 'done' ? 'Run another session' : 'Send the car out'}
            </button>
          )}
          <span className="font-timing text-sm text-smoke">Up to {BUDGET} experiments, about a minute.</span>
        </div>
        {notice && <p className="bg-asphalt px-3 py-2 font-timing text-base text-red">{notice}</p>}
        {mode === 'basic' && (
          <p className="font-timing text-sm text-smoke">The model quota is used up, so the rule-based engineer ran this session.</p>
        )}

        {report && (
          <article className="animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] border-l-4 border-red bg-asphalt p-4" aria-live="polite">
            <h2 className="text-2xl font-bold italic leading-tight">{report.report.headline}</h2>
            {report.report.paragraphs.map((p) => (
              <p key={p} className="mt-2 font-timing text-base leading-snug text-signal">
                {p}
              </p>
            ))}
            <p className="mt-2 font-timing text-xs text-smoke">Written by {sourceName(report.source)}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {changes.length > 0 && (
                <button
                  type="button"
                  onClick={raceWithIt}
                  className="speed-cut inline-flex h-11 items-center bg-red pl-6 pr-10 font-timing text-lg font-semibold text-paper hover:brightness-110"
                >
                  Race with this setup
                </button>
              )}
              <Link href="/race" className="font-timing text-base text-signal underline-offset-4 hover:underline">
                Back to the circuits
              </Link>
            </div>
          </article>
        )}
        {saved && !running && (
          <p className="font-timing text-sm text-smoke">
            Your races at {TRACKS[trackId].name} use a garage setup ({setupDiff(BASE_SETUP, saved).length} changes).{' '}
            <button
              type="button"
              onClick={() => {
                saveRaceSetup(trackId, null);
                setSaved(null);
              }}
              className="text-signal underline underline-offset-4 hover:text-red"
            >
              Go back to the base setup
            </button>
          </p>
        )}
      </section>

      <section className="flex min-w-0 flex-col gap-5" aria-label="The car and the experiments">
        <div className="relative h-[300px] md:h-[360px]">
          <GarageStage setup={onCar} testing={pending !== null} reduce={reduce} />
          {status && (
            <p
              key={status}
              className="speed-cut absolute left-0 top-2 animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] bg-tarmac py-1.5 pl-3 pr-8 font-timing text-base text-paper"
              aria-live="polite"
            >
              {status}
            </p>
          )}
        </div>
        <div className="grid gap-6 xl:grid-cols-[5fr_7fr]">
          <div>
            <h2 className="mb-2 font-timing text-sm text-smoke">Setup sheet</h2>
            <SetupSheet base={BASE_SETUP} best={best} testing={pending ? { field: pending.change.field, to: pending.change.to } : null} />
          </div>
          <div className="min-w-0">
            {log.length > 0 ? (
              <ExperimentChart log={log} budget={BUDGET} running={running ? nextN : null} />
            ) : (
              <p className="font-timing text-base text-smoke">The chart of what was tried fills in here, one experiment at a time.</p>
            )}
          </div>
        </div>
        {log.length > 0 && <ExperimentLog log={log} pending={pending} />}
      </section>
    </div>
  );
}

function ExperimentLog({ log, pending }: { log: readonly Experiment[]; pending: Pending | null }) {
  const rows = [...log].reverse();
  return (
    <ol className="flex flex-col gap-1" aria-label="Experiment log">
      {pending && (
        <li className="grid grid-cols-[2rem_1fr_auto] items-baseline gap-x-3 bg-asphalt px-3 py-2">
          <span className="font-mono text-sm text-red">{pending.n}</span>
          <div>
            <div className="font-timing text-base font-semibold text-signal">{describe(pending.change)}</div>
            <div className="font-timing text-sm text-smoke">{pending.why}</div>
          </div>
          <span className="animate-pulse font-timing text-sm text-red">On track</span>
        </li>
      )}
      {rows.map((e) => (
        <li
          key={e.n}
          className="grid animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] grid-cols-[2rem_1fr_auto] items-baseline gap-x-3 bg-asphalt px-3 py-2"
        >
          <span className="font-mono text-sm text-smoke">{e.n === 0 ? '—' : e.n}</span>
          <div className="min-w-0">
            <div className="font-timing text-base font-semibold text-signal">
              {e.change ? describe(e.change) : 'Base setup'}
              <span className="ml-2 font-timing text-xs font-normal text-smoke">{sourceName(e.source)}</span>
            </div>
            <div className="font-timing text-sm text-smoke">{e.why}</div>
          </div>
          <div className="text-right">
            <div className="font-mono text-sm tabular-nums">
              {e.change ? lapDelta(e.verdict.gain) : `${e.stats.stintPace.toFixed(2)} s`}
              {e.change && <span className="text-smoke"> ±{(2 * e.verdict.se).toFixed(2)}</span>}
            </div>
            {e.change && (
              <div className="flex items-center justify-end gap-1.5 font-timing text-sm">
                <span className={`h-2 w-2 rounded-full ${e.verdict.keep ? 'bg-green' : 'border-2 border-smoke'}`} aria-hidden />
                <span className={e.verdict.keep ? 'font-semibold text-signal' : 'text-smoke'}>
                  {e.verdict.keep ? 'Kept' : `Reverted, ${e.verdict.reason}`}
                </span>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
