'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { speedOf, type Compound, type StrategyOption } from '@undercut/sim';
import type { RadioController } from '@/lib/game/radio';
import type { DriveSession } from '@/lib/game/session';
import { computeFeatures } from '@/lib/tactical/features';
import { predictRivalPit } from '@/lib/tactical/rivals';

const COMPOUND_BG: Record<Compound, string> = {
  soft: 'var(--color-soft)',
  medium: 'var(--color-medium)',
  hard: 'var(--color-hard)',
};
const NAME: Record<Compound, string> = { soft: 'softs', medium: 'mediums', hard: 'hards' };
const AGENT = {
  engineer: { name: 'Engineer', colour: 'var(--color-signal)' },
  strategist: { name: 'Strategist', colour: 'var(--color-purple)' },
  tyreEnergy: { name: 'Tyres & energy', colour: 'var(--color-wet)' },
  rivalAnalyst: { name: 'Rival analyst', colour: 'var(--color-harvest)' },
  drivingCoach: { name: 'Driving coach', colour: 'var(--color-green)' },
} as const;

interface Sample {
  s: number;
  kph: number;
  throttle: number;
  brake: number;
}

/** The player's lap so far, sampled 10 times a second; the last full lap is kept for comparison. */
function useTelemetry(session: DriveSession) {
  const [trace, setTrace] = useState<{ now: Sample[]; last: Sample[]; lap: number }>({ now: [], last: [], lap: 0 });
  const buf = useRef<{ now: Sample[]; last: Sample[]; lap: number }>({ now: [], last: [], lap: 0 });
  useEffect(() => {
    const id = window.setInterval(() => {
      const car = session.car;
      const b = buf.current;
      if (car.timing.lap !== b.lap) {
        b.last = b.lap > 0 ? b.now : [];
        b.now = [];
        b.lap = car.timing.lap;
      }
      if (car.timing.lap > 0 && !car.finished) {
        b.now.push({ s: car.pos.s, kph: speedOf(car.state) * 3.6, throttle: car.state.throttle, brake: car.state.brake });
      }
      setTrace({ now: [...b.now], last: b.last, lap: b.lap });
    }, 100);
    return () => window.clearInterval(id);
  }, [session]);
  return trace;
}

function Panel({ title, note, children, className = '' }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 bg-asphalt p-3 ${className}`}>
      <h3 className="flex items-baseline justify-between gap-3 font-timing text-sm font-semibold text-signal">
        {title}
        {note && <span className="font-normal text-smoke">{note}</span>}
      </h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

const TW = 600;
const TH = 150;

/** Speed against the reference lap by distance, with throttle and brake beneath. */
function Telemetry({ session }: { session: DriveSession }) {
  const { now, last } = useTelemetry(session);
  const L = session.track.length;
  // Prefer the coach's best clean lap (recorded every 2 m, there from the first clean lap).
  const best = session.bestTrace;
  const bestPath = useMemo(() => {
    if (!best) return '';
    const step = Math.max(1, Math.floor(best.speed.length / 300));
    const pts: string[] = [];
    for (let i = 0; i < best.speed.length; i += step) pts.push(`${(((i * best.step) / L) * TW).toFixed(1)},${(TH - (best.speed[i]! * 3.6 * TH) / 360).toFixed(1)}`);
    return `M${pts.join(' L')}`;
  }, [best, L]);
  const ref = session.referenceSpeed;
  const refPath = useMemo(() => {
    const step = Math.max(1, Math.floor(ref.length / 300));
    const pts: string[] = [];
    for (let i = 0; i < ref.length; i += step) pts.push(`${((i / ref.length) * TW).toFixed(1)},${(TH - (ref[i]! * 3.6 * TH) / 360).toFixed(1)}`);
    return `M${pts.join(' L')}`;
  }, [ref]);
  const path = (pts: Sample[]) => (pts.length > 1 ? `M${pts.map((p) => `${((p.s / L) * TW).toFixed(1)},${(TH - (p.kph * TH) / 360).toFixed(1)}`).join(' L')}` : '');
  const head = now[now.length - 1];
  const corners = session.track.data.corners;
  return (
    <div>
      <svg viewBox={`0 0 ${TW} ${TH + 40}`} className="w-full" role="img" aria-label="Speed trace against the reference lap">
        {[100, 200, 300].map((k) => (
          <g key={k}>
            <line x1={0} x2={TW} y1={TH - (k * TH) / 360} y2={TH - (k * TH) / 360} stroke="var(--color-graphite)" strokeWidth={1} />
            <text x={2} y={TH - (k * TH) / 360 - 3} className="fill-smoke font-mono text-[10px]">
              {k}
            </text>
          </g>
        ))}
        {corners.map((c) => (
          <text key={`${c.number}${c.letter}`} x={(c.s / L) * TW} y={TH + 12} textAnchor="middle" className="fill-smoke font-mono text-[9px]">
            {c.number}
            {c.letter}
          </text>
        ))}
        <path d={refPath} fill="none" stroke="var(--color-smoke)" strokeWidth={1.5} strokeDasharray="4 3" />
        <path d={best ? bestPath : path(last)} fill="none" stroke="var(--color-graphite)" strokeWidth={2} />
        <path d={path(now)} fill="none" stroke="var(--color-red)" strokeWidth={2} strokeLinejoin="round" />
        {head && <circle cx={(head.s / L) * TW} cy={TH - (head.kph * TH) / 360} r={4} fill="var(--color-red)" stroke="var(--color-asphalt)" strokeWidth={2} />}
        {now.map((p, i) =>
          i % 2 === 0 ? (
            <g key={i}>
              <rect x={(p.s / L) * TW} y={TH + 18} width={2} height={8} fill="var(--color-green)" opacity={p.throttle} />
              <rect x={(p.s / L) * TW} y={TH + 28} width={2} height={8} fill="var(--color-red)" opacity={p.brake} />
            </g>
          ) : null,
        )}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-timing text-xs text-smoke">
        <span className="flex items-center gap-1.5">
          <span className="h-[2px] w-4 bg-red" />
          This lap (km/h)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-[2px] w-4 bg-graphite" />
          {best ? `Best clean lap (lap ${best.lap})` : 'Last lap'}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0 w-4 border-t-2 border-dashed border-smoke" />
          Reference
        </span>
        <span>Strips: throttle (green), brake (red)</span>
      </div>
    </div>
  );
}

/** Every car's race so far as tyre stints, in running order. */
function Stints({ session }: { session: DriveSession }) {
  const total = session.totalLaps;
  const order = [...session.race.cars].sort((a, b) => a.position - b.position);
  return (
    <div className="flex flex-col gap-1" role="table" aria-label="Tyre stints">
      {order.map((c) => {
        const stints = session.stints[c.id] ?? [];
        const lapNow = Math.min(total, Math.max(1, c.timing.lap));
        return (
          <div key={c.id} role="row" className="grid grid-cols-[2.5rem_1fr] items-center gap-2">
            <span role="cell" className={`font-timing text-sm ${c.id === 0 ? 'font-semibold text-red' : 'text-signal'}`}>
              {c.id === 0 ? 'YOU' : session.teams[c.id]!.driver.code}
            </span>
            <span role="cell" className="relative h-3 bg-carbon">
              {stints.map((st, i) => {
                const end = i + 1 < stints.length ? stints[i + 1]!.fromLap - 1 : lapNow;
                if (end < st.fromLap) return null;
                return (
                  <span
                    key={i}
                    title={`${NAME[st.compound]} from lap ${st.fromLap}`}
                    className={`absolute inset-y-0 ${st.compound === 'hard' ? 'ring-1 ring-inset ring-smoke' : ''}`}
                    style={{
                      left: `calc(${((st.fromLap - 1) / total) * 100}% + ${i > 0 ? 2 : 0}px)`,
                      width: `calc(${((end - st.fromLap + 1) / total) * 100}% - ${i > 0 ? 2 : 0}px)`,
                      background: COMPOUND_BG[st.compound],
                    }}
                  />
                );
              })}
            </span>
          </div>
        );
      })}
      <div className="grid grid-cols-[2.5rem_1fr] gap-2 font-mono text-[10px] text-smoke">
        <span />
        <span className="flex justify-between">
          <span>Lap 1</span>
          <span>{total}</span>
        </span>
      </div>
    </div>
  );
}

function planName(o: StrategyOption): string {
  if (!o.stops.length) return 'No more stops';
  return o.stops.map((s) => `Box ${s.afterLap === 1 ? 'this lap' : `in ${s.afterLap} laps`} for ${NAME[s.compound]}`).join(', then ');
}

export function PitWall({ session, radio, onClose }: { session: DriveSession; radio: RadioController | null; onClose: () => void }) {
  useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot); // refresh with the HUD (15 Hz)
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  // Strategy and rival predictions: once a second is plenty.
  const { features, rivals } = useMemo(() => {
    const v = session.tacticalView();
    const f = computeFeatures(v);
    const near = v.field
      .filter((c) => c.gapToPlayerS !== null && c.gapToPlayerS !== 0 && !c.inPit && Math.abs(c.gapToPlayerS) < 12)
      .sort((a, b) => Math.abs(a.gapToPlayerS!) - Math.abs(b.gapToPlayerS!))
      .slice(0, 4)
      .map((c) => ({ c, p: predictRivalPit(c, v) }));
    return { features: f, rivals: near };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read on the 1 s tick
  }, [session, tick]);
  const thoughts = useSyncExternalStore(radio?.subscribe ?? noopSubscribe, () => radio?.getSnapshot().thoughts ?? EMPTY, () => EMPTY);
  const best = features.strategy[0];
  const worst = Math.max(...features.strategy.map((o) => o.timeS - (best?.timeS ?? 0)), 1);

  return (
    <aside
      className="absolute bottom-0 right-0 top-0 z-20 hidden w-[min(820px,62vw)] flex-col gap-2 overflow-y-auto bg-carbon/90 p-3 backdrop-blur md:flex motion-safe:animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)]"
      aria-label="Pit wall"
    >
      <header className="speed-cut flex items-center justify-between bg-tarmac py-2 pl-4 pr-8 text-paper">
        <h2 className="display text-2xl">Pit wall</h2>
        <button type="button" onClick={onClose} className="font-timing text-sm text-paper/80 hover:text-paper">
          Close <kbd className="ml-1 border border-paper/40 px-1 font-mono text-xs">P</kbd>
        </button>
      </header>
      <Panel title="Telemetry" note={`Lap ${Math.max(1, session.car.timing.lap)} of ${session.totalLaps}`}>
        <Telemetry session={session} />
      </Panel>
      <div className="grid gap-2 lg:grid-cols-2">
        <Panel title="Stints" note="Tyre per lap, running order">
          <Stints session={session} />
        </Panel>
        <Panel title="Strategist's options" note="Race time vs the best plan">
          {features.strategy.length ? (
            <ol className="flex flex-col gap-2">
              {features.strategy.map((o, i) => {
                const d = o.timeS - (best?.timeS ?? o.timeS);
                return (
                  <li key={i}>
                    <div className="flex items-baseline justify-between gap-2 font-timing text-sm">
                      <span className={i === 0 ? 'font-semibold text-signal' : 'text-signal'}>{planName(o)}</span>
                      <span className="font-mono text-xs tabular-nums text-smoke">{i === 0 ? 'best' : `+${d.toFixed(1)} s`}</span>
                    </div>
                    <div className="mt-1 h-1.5 bg-carbon">
                      <div className="h-1.5" style={{ width: `${i === 0 ? 100 : Math.max(4, 100 - (d / worst) * 100)}%`, background: i === 0 ? 'var(--color-purple)' : 'var(--color-graphite)' }} />
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="font-timing text-sm text-smoke">Waiting for the first lap.</p>
          )}
          <p className="mt-2 font-timing text-xs text-smoke">Same strategy model the Strategist and the rival teams use, on your tyres' measured wear.</p>
        </Panel>
        <Panel title="Rival predictions" note="When each car near you will stop">
          {rivals.length ? (
            <ul className="flex flex-col gap-1.5">
              {rivals.map(({ c, p }) => (
                <li key={c.code} className="grid grid-cols-[3rem_1fr_auto] items-center gap-2 font-timing text-sm">
                  <span className="font-semibold">{c.code}</span>
                  <span className="text-signal">
                    {c.gapToPlayerS! > 0 ? `+${c.gapToPlayerS!.toFixed(1)} s behind` : `${(-c.gapToPlayerS!).toFixed(1)} s ahead`} ·{' '}
                    {p.pitInLaps === null ? 'no stop' : p.pitInLaps === 1 ? `boxes this lap` : `boxes in ${p.pitInLaps} laps`}
                    {p.compound ? ` for ${NAME[p.compound]}` : ''}
                  </span>
                  <span className="flex items-center gap-1.5" title="Confidence">
                    <span className="h-1.5 w-12 bg-carbon">
                      <span className="block h-1.5" style={{ width: `${p.confidence * 100}%`, background: 'var(--color-harvest)' }} />
                    </span>
                    <span className="w-8 text-right font-mono text-xs tabular-nums text-smoke">{Math.round(p.confidence * 100)}%</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-timing text-sm text-smoke">Nobody within 12 s.</p>
          )}
        </Panel>
        <Panel title="Crew feed" note="What each agent concluded">
          {thoughts.length ? (
            <ul className="flex flex-col gap-1.5">
              {thoughts.map((t, i) => (
                <li key={`${t.agent}-${i}-${t.text}`} className="border-l-2 pl-2 font-timing text-sm leading-snug" style={{ borderColor: AGENT[t.agent].colour }}>
                  <span className="font-semibold" style={{ color: AGENT[t.agent].colour }}>
                    {AGENT[t.agent].name}
                  </span>{' '}
                  <span className="text-signal">{t.text}</span>
                  <span className="ml-1 font-mono text-[10px] text-smoke">{t.source === 'rules' ? 'rules' : t.source.split(':')[0]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-timing text-sm text-smoke">The crew hasn&apos;t said anything yet.</p>
          )}
        </Panel>
      </div>
    </aside>
  );
}

const EMPTY: never[] = [];
const noopSubscribe = () => () => undefined;
