'use client';

import { WhatIf } from './WhatIf';
import { Stewards } from './Stewards';
import { withIncidents } from '@/lib/steward/reel';
import type { Incident } from '@/lib/steward/types';
import { useEffect, useMemo, useState } from 'react';
import { tendencies } from '@/lib/coach/profile';
import { summarise, type CornerSummary, type DebriefSummary } from '@/lib/coach/debrief';
import { sessionId } from '@/lib/game/radio';
import type { DriveSession } from '@/lib/game/session';
import { highlights, type Highlight, type ShotKind } from '@/lib/replay/director';
import { ReplayPlayer } from '@/lib/replay/player';
import { formatLapTime, mapGeometry } from '@/lib/track-geometry';

interface Report {
  headline: string;
  paragraphs: string[];
  focus: string[];
}

const SHOT_NAME: Record<ShotKind, string> = { trackside: 'Trackside camera', chase: 'Chase camera', heli: 'Helicopter', onboard: 'Onboard' };
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** Loss per lap colour: within a tenth is green, under three tenths yellow, more is red. */
const lossColour = (s: number) => (s < 0.1 ? 'var(--color-green)' : s < 0.3 ? 'var(--color-yellow)' : 'var(--color-red)');

/** Plays the AI Director's highlights in the 3D scene while it is open. */
function useReel(session: DriveSession, incidents: Incident[]) {
  const player = useMemo(() => {
    const rec = session.recorder.build();
    const codes = session.teams.map((t) => t.driver.code);
    const idOf = (code: string) => (code === 'YOU' ? 0 : Math.max(0, codes.indexOf(code)));
    const reel = withIncidents(highlights(rec, codes), incidents, idOf);
    if (reel.length === 0) return null;
    const p = new ReplayPlayer(rec, reel);
    p.onEnd = () => p.jump(0); // loop the reel
    return p;
  }, [session, incidents]);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!player) return;
    session.setReplay(player);
    const id = setInterval(() => tick((n) => n + 1), 200); // progress bar and captions
    return () => {
      clearInterval(id);
      session.setReplay(null);
    };
  }, [session, player]);
  return player;
}

function useReport(summary: DebriefSummary) {
  const [state, setState] = useState<{ report: Report; source: string } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/debrief', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sessionId(), summary }), signal: abort.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { report: Report; source: string } | null) => j && setState(j))
      .catch(() => {});
    return () => abort.abort();
  }, [summary]);
  return state;
}

function Caption({ player }: { player: ReplayPlayer }) {
  const h = player.highlight;
  const shot = player.shot;
  if (!h) return null;
  return (
    <div key={player.highlightIndex} className="pointer-events-none absolute left-4 top-4 max-w-[46vw] animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] md:left-6 md:top-6">
      <div className="speed-cut inline-flex items-center gap-3 bg-red py-1.5 pl-3 pr-7 text-paper">
        <span className="font-timing text-sm font-semibold">Replay</span>
        <span className="tabular font-mono text-sm">{clock(player.t)}</span>
      </div>
      <h2 className="display mt-1 bg-asphalt/90 px-3 py-2 text-3xl text-signal md:text-4xl">{h.title}</h2>
      {shot && <p className="inline-block bg-tarmac px-3 py-1 font-timing text-sm text-paper">{SHOT_NAME[shot.kind]}</p>}
    </div>
  );
}

function Reel({ player }: { player: ReplayPlayer }) {
  return (
    <ol className="absolute bottom-5 left-4 right-[460px] hidden gap-1 md:flex" aria-label="Highlights">
      {player.reel.map((h: Highlight, i) => {
        const on = i === player.highlightIndex;
        const k = on ? Math.min(1, (player.t - h.startT) / (h.endT - h.startT)) : 0;
        return (
          <li key={i} className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => player.jump(i)}
              className={`relative w-full overflow-hidden px-3 py-2 text-left font-timing backdrop-blur ${on ? 'bg-tarmac text-paper' : 'bg-asphalt/80 text-signal hover:bg-asphalt'}`}
            >
              <span className="block truncate text-sm font-semibold">{h.title}</span>
              <span className={`tabular block font-mono text-xs ${on ? 'text-paper/70' : 'text-smoke'}`}>{clock(h.startT)}</span>
              <span className="absolute bottom-0 left-0 h-[3px] bg-red transition-[width] duration-200 ease-linear" style={{ width: `${k * 100}%` }} />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function CornerMap({ session, corners }: { session: DriveSession; corners: CornerSummary[] }) {
  const geo = useMemo(() => mapGeometry(session.track.data, 400, 30, 2), [session]);
  const pts = geo.points;
  const at = (s: number) => pts[Math.round(s / session.track.data.stepM / 2) % pts.length]!;
  return (
    <svg viewBox={geo.viewBox} className="mx-auto w-full max-w-[300px]" role="img" aria-label="Track map with the time lost in each corner">
      <path d={geo.path} fill="none" stroke="var(--color-graphite)" strokeWidth={10} strokeLinejoin="round" />
      {session.zones.map((z) => {
        const c = corners.find((x) => x.corner === z.name);
        if (!c) return null;
        const [x, y] = at(z.apexS);
        const [bx, by] = at(z.refBrakeS);
        return (
          <g key={z.name}>
            <circle cx={bx} cy={by} r={5} fill="var(--color-signal)" />
            <circle cx={x} cy={y} r={14} fill={lossColour(c.avgLossS)} stroke="var(--color-asphalt)" strokeWidth={3} />
            <text x={x} y={y - 20} textAnchor="middle" className="font-timing" fontSize={20} fill="var(--color-signal)">
              {z.name.replace('Turn ', 'T')}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CornerRows({ corners }: { corners: CornerSummary[] }) {
  const max = Math.max(0.3, ...corners.map((c) => c.avgLossS));
  return (
    <ul className="space-y-2">
      {[...corners]
        .sort((a, b) => b.avgLossS - a.avgLossS)
        .map((c) => (
          <li key={c.corner} className="font-timing">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">{c.corner}</span>
              <span className="tabular font-mono text-sm">{c.avgLossS > 0 ? '+' : ''}{c.avgLossS.toFixed(2)} s</span>
            </div>
            <div className="mt-0.5 h-1.5 bg-carbon">
              <div className="h-full" style={{ width: `${(Math.max(0, c.avgLossS) / max) * 100}%`, background: lossColour(c.avgLossS) }} />
            </div>
            {c.tip && c.avgLossS >= 0.12 && <p className="mt-1 text-sm text-smoke">{c.tip.text}</p>}
          </li>
        ))}
    </ul>
  );
}

function Laps({ summary }: { summary: DebriefSummary }) {
  const best = summary.bestLapS;
  const worst = Math.max(...summary.laps.map((l) => l.timeS));
  return (
    <ol className="space-y-1">
      {summary.laps.map((l) => (
        <li key={l.lap} className="grid grid-cols-[3rem_1fr_5.5rem] items-center gap-2 font-timing text-sm">
          <span className="text-smoke">Lap {l.lap}</span>
          <span className="h-1.5 bg-carbon">
            <span
              className="block h-full"
              style={{
                width: `${best && worst > best ? 15 + 85 * (1 - (l.timeS - best) / (worst - best)) : 100}%`,
                background: !l.valid ? 'var(--color-graphite)' : l.timeS === best ? 'var(--color-purple)' : 'var(--color-signal)',
              }}
            />
          </span>
          <span className={`tabular text-right font-mono ${l.valid ? '' : 'text-smoke line-through'}`}>{formatLapTime(l.timeS)}</span>
        </li>
      ))}
    </ol>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-graphite px-5 py-4">
      <h3 className="mb-3 font-timing text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** After the flag: the AI Director's replays, the coach's report and the corner-by-corner breakdown. */
export function Debrief({ session, onClose }: { session: DriveSession; onClose: () => void }) {
  const incidents = useMemo(() => session.witness.finish(), [session]);
  const player = useReel(session, incidents);
  const summary = useMemo(
    () => summarise(session.coachedLaps, { track: session.track.data.name, position: session.car.position, carCount: session.race.cars.length, driver: tendencies(session.profile, session.trackId) }),
    [session],
  );
  const report = useReport(summary);
  const [forgotten, setForgotten] = useState(false);

  return (
    <div className="absolute inset-0 z-30">
      {player && <Caption player={player} />}
      {player && <Reel player={player} />}
      <aside
        className="absolute bottom-0 right-0 top-0 flex w-full flex-col overflow-y-auto bg-asphalt/95 text-signal shadow-[0_0_40px_rgba(0,0,0,0.25)] backdrop-blur md:w-[440px] motion-safe:animate-[toast-in_var(--dur-reveal)_var(--ease-broadcast)]"
        aria-label="Debrief"
      >
        <header className="speed-cut flex items-baseline justify-between bg-red px-5 py-3 text-paper">
          <h2 className="display text-3xl">Debrief</h2>
          <span className="font-timing text-lg">
            P{summary.position} of {summary.carCount}
          </span>
        </header>
        <Section title="Coach's report">
          {report ? (
            <>
              <p className="display text-2xl leading-tight">{report.report.headline}</p>
              {report.report.paragraphs.map((p, i) => (
                <p key={i} className="mt-2 text-[15px] leading-snug">
                  {p}
                </p>
              ))}
              <p className="mt-3 font-timing text-xs text-smoke">{report.source === 'rules' ? 'Written by the rule-based coach' : `Written by ${report.source.split(':')[0]}`}</p>
            </>
          ) : (
            <p className="font-timing text-smoke motion-safe:animate-pulse">The coach is going through your laps…</p>
          )}
        </Section>
        <Section title="Stewards">
          <Stewards session={session} incidents={incidents} player={player} />
        </Section>
        <Section title="What if">
          <WhatIf session={session} />
        </Section>
        {summary.cleanLaps > 0 && (
          <Section title="Where the time went">
            <CornerMap session={session} corners={summary.corners} />
            <p className="mb-3 mt-1 font-timing text-xs text-smoke">Average time lost per clean lap against the reference lap. Black dots: the reference brake points.</p>
            <CornerRows corners={summary.corners} />
          </Section>
        )}
        <Section title="Your laps">
          <Laps summary={summary} />
          <p className="mt-2 font-timing text-xs text-smoke">Purple: best lap. Struck through: pit stop or track limits.</p>
        </Section>
        <Section title="What the crew remembers">
          {summary.driver.length && !forgotten ? (
            <>
              <ul className="list-disc space-y-1 pl-5 text-[15px]">
                {summary.driver.map((d) => (
                  <li key={d}>{d}.</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  session.forgetDriver();
                  setForgotten(true);
                }}
                className="mt-3 font-timing text-sm text-smoke underline hover:text-red"
              >
                Forget my driving
              </button>
            </>
          ) : (
            <p className="text-[15px] text-smoke">{forgotten ? 'Forgotten. The crew starts fresh next race.' : 'Nothing yet. After a few clean laps the crew starts to learn your habits; they stay in this browser only.'}</p>
          )}
        </Section>
        <div className="mt-auto flex gap-2 border-t border-graphite p-4">
          <button type="button" onClick={onClose} className="flex-1 bg-carbon px-3 py-2 font-timing text-signal hover:bg-graphite">
            Back to results
          </button>
          <button type="button" onClick={() => window.location.reload()} className="speed-cut flex-1 bg-red px-3 py-2 font-timing text-paper hover:bg-red-deep">
            Race again
          </button>
        </div>
      </aside>
    </div>
  );
}
