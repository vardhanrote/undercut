'use client';

import { useEffect, useRef, useState } from 'react';
import type { Compound } from '@undercut/sim';
import type { DriveSession } from '@/lib/game/session';
import type { PlannedPit, WhatIfResult } from '@/lib/whatif/run';
import type { WhatIfJob, WhatIfMessage } from '@/lib/whatif/whatif.worker';

type Choice = Compound | 'none';
const CHOICES: { id: Choice; label: string }[] = [
  { id: 'soft', label: 'Softs' },
  { id: 'medium', label: 'Mediums' },
  { id: 'hard', label: 'Hards' },
  { id: 'none', label: 'No stop' },
];
const SWATCH: Record<Compound, string> = { soft: 'bg-[var(--color-soft)]', medium: 'bg-[var(--color-medium)]', hard: 'bg-[var(--color-hard)] ring-1 ring-signal' };

interface Outcome {
  lap: number;
  choice: Choice;
  asRaced: WhatIfResult;
  alt: WhatIfResult;
}

const ordinal = (n: number) => `P${n}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The verdict in one line: places first, then time when the places are the same. */
function verdict(o: Outcome): string {
  const d = o.asRaced.position - o.alt.position;
  if (d > 0) return `${plural(d, 'place')} better`;
  if (d < 0) return `${plural(-d, 'place')} worse`;
  if (o.alt.time != null && o.asRaced.time != null) {
    const t = o.asRaced.time - o.alt.time;
    if (Math.abs(t) < 0.05) return 'No difference';
    return `Same place, ${Math.abs(t).toFixed(1)} s ${t > 0 ? 'quicker' : 'slower'}`;
  }
  return 'Same place';
}

function describeChoice(lap: number, c: Choice): string {
  return c === 'none' ? `No stop from lap ${lap}` : `Pit on lap ${lap} for ${c}s`;
}

/**
 * The What-If Engine in the debrief: pick a lap and a decision; the race is re-run from that
 * lap (deterministic snapshot) to the flag, against the same bot following your real plan.
 */
export function WhatIf({ session }: { session: DriveSession }) {
  const laps = [...session.snapshots.keys()].filter((l) => l < session.totalLaps).sort((a, b) => a - b);
  const stops = session.playerStops;
  const firstStop = stops[0];
  const [lap, setLap] = useState(() => (firstStop ? Math.max(laps[0] ?? 1, firstStop.lap - 2) : (laps[Math.floor(laps.length / 2)] ?? 1)));
  const [choice, setChoice] = useState<Choice>(firstStop ? firstStop.compound : 'soft');
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const jobId = useRef(0);

  useEffect(() => () => worker.current?.terminate(), []);

  if (laps.length === 0) return <p className="text-[15px] text-smoke">Finish at least two laps to re-run the race with a different call.</p>;

  const asRaced: PlannedPit[] = stops.filter((s) => s.lap >= lap);
  const alt: PlannedPit[] = choice === 'none' ? [] : [{ lap, compound: choice }];
  const same = JSON.stringify(asRaced) === JSON.stringify(alt);
  const target = session.car.timing.bestLapTime ?? session.track.data.reference.lapTimeS * 1.15;

  function run() {
    const snapshot = session.snapshots.get(lap);
    if (!snapshot) return;
    if (!worker.current) worker.current = new Worker(new URL('../../lib/whatif/whatif.worker.ts', import.meta.url), { type: 'module' });
    const id = ++jobId.current;
    const lapsToRun = session.totalLaps - lap + 1;
    setBusy({ done: 0, total: lapsToRun * 2 });
    setOutcome(null);
    setError(null);
    const fromLap = lap;
    const picked = choice;
    worker.current.onmessage = (e: MessageEvent<WhatIfMessage>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') setBusy({ done: (m.run === 'alt' ? lapsToRun : 0) + (m.lap - fromLap), total: lapsToRun * 2 });
      else if (m.type === 'done') {
        setBusy(null);
        setOutcome({ lap: fromLap, choice: picked, asRaced: m.asRaced, alt: m.alt });
      } else {
        setBusy(null);
        setError(m.message);
      }
    };
    const job: WhatIfJob = { id, snapshot, asRaced, alt, targetLapS: target };
    worker.current.postMessage(job);
  }

  return (
    <div>
      <p className="mb-3 text-[15px] leading-snug">
        Change one call and the race runs again from that lap. A bot matched to your best lap drives both versions, so only
        the decision differs.
      </p>
      <div className="flex flex-wrap items-center gap-2 font-timing">
        <label htmlFor="whatif-lap" className="text-sm text-smoke">
          From lap
        </label>
        <select
          id="whatif-lap"
          value={lap}
          onChange={(e) => setLap(Number(e.target.value))}
          disabled={busy !== null}
          className="bg-carbon px-2 py-1 font-mono text-sm text-signal"
        >
          {laps.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label="Decision">
        {CHOICES.map((c) => {
          const on = c.id === choice;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy !== null}
              onClick={() => setChoice(c.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 font-timing text-sm transition-colors duration-[var(--dur-wipe)] ${
                on ? 'bg-tarmac text-paper' : 'bg-carbon text-signal hover:bg-graphite'
              }`}
            >
              {c.id !== 'none' && <span className={`h-2.5 w-2.5 rounded-full ${SWATCH[c.id]}`} aria-hidden />}
              {c.label}
            </button>
          );
        })}
      </div>
      <p className="mt-2 font-timing text-xs text-smoke">
        You raced: {stops.length ? stops.map((s) => `pit lap ${s.lap} (${s.compound}s)`).join(', ') : 'no stop'}.
      </p>
      <button
        type="button"
        onClick={run}
        disabled={busy !== null || same}
        className="speed-cut mt-3 bg-red py-2 pl-4 pr-8 font-timing text-paper hover:bg-red-deep disabled:opacity-50"
      >
        {same ? 'That is what you did' : `Re-run: ${describeChoice(lap, choice).toLowerCase()}`}
      </button>
      {busy && (
        <div className="mt-3" aria-live="polite">
          <div className="h-1 w-full bg-graphite">
            <div className="h-1 bg-red transition-[width] duration-300" style={{ width: `${Math.min(100, (busy.done / busy.total) * 100)}%` }} />
          </div>
          <p className="mt-1 font-timing text-xs text-smoke">Racing it out to the flag, twice…</p>
        </div>
      )}
      {error && <p className="mt-3 font-timing text-sm text-red">The re-run failed: {error}</p>}
      {outcome && (
        <div className="mt-4 border-l-4 border-red bg-carbon p-3 motion-safe:animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)]" aria-live="polite">
          <p className="display text-2xl leading-tight">{verdict(outcome)}</p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 font-timing text-[15px]">
            <dt>{describeChoice(outcome.lap, outcome.choice)}</dt>
            <dd className="text-right font-mono tabular-nums">{ordinal(outcome.alt.position)}</dd>
            <dt className="text-smoke">Your plan, same bot</dt>
            <dd className="text-right font-mono tabular-nums text-smoke">{ordinal(outcome.asRaced.position)}</dd>
            <dt className="text-smoke">What you actually got</dt>
            <dd className="text-right font-mono tabular-nums text-smoke">{ordinal(session.car.position)}</dd>
          </dl>
          {outcome.alt.time != null && outcome.asRaced.time != null && (
            <p className="mt-2 font-mono text-xs tabular-nums text-smoke">
              Race time {outcome.alt.time - outcome.asRaced.time >= 0 ? '+' : '−'}
              {Math.abs(outcome.alt.time - outcome.asRaced.time).toFixed(1)} s against your plan
            </p>
          )}
        </div>
      )}
    </div>
  );
}
