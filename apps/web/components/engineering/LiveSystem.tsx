'use client';

import { useEffect, useRef, useState } from 'react';
import { AutoDriver } from '@undercut/sim';
import type { TrackId } from '@undercut/data';
import { DriveSession } from '@/lib/game/session';
import { route, type Specialist } from '@/lib/tactical/route';
import { TriggerEngine, type TacticalEvent } from '@/lib/tactical/triggers';

/** Race seconds per real second: fast enough to see events, slow enough to follow. */
const SPEED = 4;
const TACTICAL_HZ = 2;
const LAPS = 5;
const PULSE_S = 0.9;

type NodeId = 'sim' | 'vision' | 'tactical' | 'engineer' | Specialist | 'gate' | 'voice';

const NODES: Record<NodeId, { x: number; y: number; w: number; label: string; sub: string; colour?: string }> = {
  sim: { x: 20, y: 150, w: 130, label: 'Simulator', sub: '120 Hz · browser' },
  vision: { x: 20, y: 270, w: 130, label: 'Vision', sub: '5–10 Hz · worker' },
  tactical: { x: 210, y: 150, w: 130, label: 'Tactical layer', sub: '2 Hz · rules' },
  engineer: { x: 400, y: 150, w: 150, label: 'Race Engineer', sub: 'routing · LangGraph' },
  strategist: { x: 620, y: 30, w: 140, label: 'Strategist', sub: 'Gemini', colour: 'var(--color-purple)' },
  tyreEnergy: { x: 620, y: 110, w: 140, label: 'Tyres & energy', sub: 'Groq', colour: 'var(--color-wet)' },
  rivalAnalyst: { x: 620, y: 190, w: 140, label: 'Rival analyst', sub: 'Gemini', colour: 'var(--color-harvest)' },
  drivingCoach: { x: 620, y: 270, w: 140, label: 'Driving coach', sub: 'Groq', colour: 'var(--color-green)' },
  gate: { x: 820, y: 150, w: 120, label: 'Radio Gate', sub: 'priority · de-dup' },
  voice: { x: 820, y: 270, w: 120, label: 'Voice', sub: 'speech' },
};
const H = 52;
const SPECIALISTS: Specialist[] = ['strategist', 'tyreEnergy', 'rivalAnalyst', 'drivingCoach'];

const mid = (n: NodeId, side: 'l' | 'r' | 't' | 'b') => {
  const b = NODES[n];
  return side === 'l' ? [b.x, b.y + H / 2] : side === 'r' ? [b.x + b.w, b.y + H / 2] : side === 't' ? [b.x + b.w / 2, b.y] : [b.x + b.w / 2, b.y + H];
};

type EdgeId = `${NodeId}>${NodeId}`;
function edgePath(a: NodeId, b: NodeId): string {
  if (a === 'gate' && b === 'voice') {
    const [x0, y0] = mid('gate', 'b');
    const [x1, y1] = mid('voice', 't');
    return `M${x0},${y0} L${x1},${y1}`;
  }
  if (a === 'vision') {
    const [x0, y0] = mid('vision', 'r');
    const [x1, y1] = mid('tactical', 'b');
    return `M${x0},${y0} C${x1},${y0} ${x1},${y0} ${x1},${y1}`;
  }
  const [x0, y0] = mid(a, 'r');
  const [x1, y1] = mid(b, 'l');
  const cx = (x0 + x1) / 2;
  return `M${x0},${y0} C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
}
const EDGES: [NodeId, NodeId][] = [
  ['sim', 'tactical'],
  ['vision', 'tactical'],
  ['tactical', 'engineer'],
  ...SPECIALISTS.map((s) => ['engineer', s] as [NodeId, NodeId]),
  ...SPECIALISTS.map((s) => [s, 'gate'] as [NodeId, NodeId]),
  ['engineer', 'gate'],
  ['gate', 'voice'],
];

interface Pulse {
  edge: EdgeId;
  /** Real time (s) it starts, from the page clock. */
  start: number;
  colour: string;
}

interface LogLine {
  t: number;
  lap: number;
  type: string;
  to: Specialist[];
}

const EVENT_NAME: Record<string, string> = {
  lap: 'Lap complete',
  finalLap: 'Final lap',
  cliffSoon: 'Tyre cliff close',
  pitWindow: 'Pit window open',
  boxNow: 'Box now',
  gapAhead: 'Car ahead in range',
  gapBehind: 'Car behind in range',
  energyCritical: 'Battery critical',
  gainedPlace: 'Gained a place',
  lostPlace: 'Lost a place',
  contact: 'Contact',
  trackLimits: 'Track limits',
  rivalPitted: 'Rival pitted',
  pitIn: 'Pit in',
  pitOut: 'Pit out',
  start: 'Lights out',
  finish: 'Chequered flag',
  driverQuery: 'Driver question',
};
const AGENT_NAME: Record<Specialist, string> = { strategist: 'Strategist', tyreEnergy: 'Tyres & energy', rivalAnalyst: 'Rival analyst', drivingCoach: 'Driving coach' };

/**
 * The system diagram with real events in it: a headless race (the same simulator and tactical
 * layer as the game, an AI driving) runs in this page, and every tactical event travels the
 * real routing to the specialists it would wake. No model is called here.
 */
export function LiveSystem() {
  const [counts, setCounts] = useState({ steps: 0, ticks: 0, events: 0, lap: 0, track: '' });
  const [consults, setConsults] = useState<Record<Specialist, number>>({ strategist: 0, tyreEnergy: 0, rivalAnalyst: 0, drivingCoach: 0 });
  const [log, setLog] = useState<LogLine[]>([]);
  const [lit, setLit] = useState<Partial<Record<NodeId, number>>>({});
  const pulses = useRef<Pulse[]>([]);
  const svg = useRef<SVGSVGElement | null>(null);
  const paths = useRef<Map<EdgeId, SVGPathElement>>(new Map());
  const dots = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let session: DriveSession;
    let triggers: TriggerEngine;
    let nextTick = 0;
    let steps = 0;
    let ticks = 0;
    let events = 0;
    let trackIdx = 0;
    const tracks: TrackId[] = ['bahrain', 'monza'];
    const clock = () => performance.now() / 1000;

    const fresh = () => {
      session = new DriveSession(tracks[trackIdx++ % tracks.length]!, undefined, LAPS);
      const ai = new AutoDriver(session.track, session.car.params);
      session.controlOverride = () => ai.control(session.car);
      session.input.onFirstInput?.();
      triggers = new TriggerEngine();
      nextTick = 0;
    };
    fresh();

    const light = (ids: NodeId[]) => setLit((l) => ({ ...l, ...Object.fromEntries(ids.map((i) => [i, clock()])) }));
    const pulse = (a: NodeId, b: NodeId, colour: string, delay = 0) => pulses.current.push({ edge: `${a}>${b}`, start: clock() + delay, colour });

    const onEvent = (e: TacticalEvent, to: Specialist[]) => {
      const c = 'var(--color-red)';
      pulse('tactical', 'engineer', c);
      to.forEach((s) => {
        pulse('engineer', s, NODES[s].colour!, PULSE_S);
        pulse(s, 'gate', NODES[s].colour!, PULSE_S * 2);
      });
      if (!to.length) pulse('engineer', 'gate', c, PULSE_S);
      if (e.priority !== 'info') pulse('gate', 'voice', c, PULSE_S * (to.length ? 3 : 2));
      light(['tactical', 'engineer', ...to, 'gate']);
      setConsults((k) => {
        const n = { ...k };
        for (const s of to) n[s]++;
        return n;
      });
      setLog((l) => [{ t: session.race.time, lap: Math.max(1, session.car.timing.lap), type: e.type, to }, ...l].slice(0, 7));
    };

    const sim = window.setInterval(() => {
      const frames = Math.round((SPEED * 60) / 20);
      for (let i = 0; i < frames; i++) {
        session.update(1 / 60);
        steps += 2;
      }
      const t = session.race.time;
      if (t >= nextTick) {
        nextTick = t + 1 / TACTICAL_HZ;
        ticks++;
        const view = session.tacticalView();
        const evs = triggers.update(view, session.drainIncidents(), t);
        if (ticks % 2 === 0) pulse('sim', 'tactical', 'var(--color-smoke)');
        for (const e of evs) {
          events++;
          onEvent(e, triggers.features ? route(e, view, triggers.features) : []);
        }
      }
      setCounts({ steps, ticks, events, lap: Math.min(LAPS, Math.max(1, session.car.timing.lap)), track: session.track.data.name });
      if (session.phase === 'finished') fresh();
    }, 50);

    // Pulses: dots moving along the real edge paths.
    let raf = 0;
    const frame = () => {
      const now = clock();
      pulses.current = pulses.current.filter((p) => now - p.start < PULSE_S);
      const g = dots.current;
      if (g) {
        while (g.childNodes.length < pulses.current.length) {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('r', '5');
          g.appendChild(c);
        }
        pulses.current.forEach((p, i) => {
          const el = g.childNodes[i] as SVGCircleElement;
          const path = paths.current.get(p.edge);
          const k = (now - p.start) / PULSE_S;
          if (!path || k < 0 || reduced) {
            el.setAttribute('opacity', '0');
            return;
          }
          const pt = path.getPointAtLength(k * path.getTotalLength());
          el.setAttribute('cx', String(pt.x));
          el.setAttribute('cy', String(pt.y));
          el.setAttribute('fill', p.colour);
          el.setAttribute('opacity', '1');
        });
        for (let i = pulses.current.length; i < g.childNodes.length; i++) (g.childNodes[i] as SVGCircleElement).setAttribute('opacity', '0');
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      window.clearInterval(sim);
      cancelAnimationFrame(raf);
    };
  }, []);

  const now = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
  const isLit = (n: NodeId) => (lit[n] ?? -10) > now - 1.2;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 bg-asphalt p-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 font-timing text-sm text-smoke">
          <span>
            Live: an AI driving {counts.track}, lap {counts.lap} of {LAPS}, at {SPEED}× speed
          </span>
          <span className="tabular font-mono">
            {counts.steps.toLocaleString('en-GB')} sim steps · {counts.ticks} tactical ticks · {counts.events} events
          </span>
        </div>
        <svg ref={svg} viewBox="0 0 960 340" className="w-full" role="img" aria-label="UNDERCUT's agent system: simulator and vision feed a rule-based tactical layer, which wakes the Race Engineer; it routes to four specialists, whose results pass the Radio Gate to the voice.">
          {EDGES.map(([a, b]) => (
            <path
              key={`${a}>${b}`}
              ref={(el) => {
                if (el) paths.current.set(`${a}>${b}`, el);
              }}
              d={edgePath(a, b)}
              fill="none"
              stroke="var(--color-graphite)"
              strokeWidth={2}
              strokeDasharray={a === 'vision' ? '5 4' : undefined}
            />
          ))}
          <g ref={dots} />
          {(Object.keys(NODES) as NodeId[]).map((id) => {
            const n = NODES[id];
            const on = isLit(id);
            const count = (SPECIALISTS as string[]).includes(id) ? consults[id as Specialist] : null;
            return (
              <g key={id} className="transition-opacity" opacity={id === 'vision' ? 0.55 : 1}>
                <rect x={n.x} y={n.y} width={n.w} height={H} fill={on ? 'var(--color-tarmac)' : 'var(--color-carbon)'} stroke={n.colour ?? 'var(--color-graphite)'} strokeWidth={n.colour ? 2 : 1} />
                {n.colour && <rect x={n.x} y={n.y} width={5} height={H} fill={n.colour} />}
                <text x={n.x + 12} y={n.y + 22} className="font-timing" fontSize={16} fontWeight={600} fill={on ? 'var(--color-paper)' : 'var(--color-signal)'}>
                  {n.label}
                </text>
                <text x={n.x + 12} y={n.y + 40} className="font-timing" fontSize={12} fill={on ? 'var(--color-paper)' : 'var(--color-smoke)'}>
                  {n.sub}
                  {count !== null ? ` · ${count}` : ''}
                </text>
              </g>
            );
          })}
        </svg>
        <p className="mt-2 font-timing text-xs text-smoke">
          The simulator, tactical layer and routing here are the game&apos;s own code, running in this page. No model is called on this page; in a race the specialists are LLM calls on the server. Vision is off here (dashed): in the game it can replace the true rival data.
        </p>
      </div>
      <aside className="bg-asphalt p-4">
        <h3 className="font-timing text-base font-semibold">Events, newest first</h3>
        <ol className="mt-2 flex flex-col gap-2" aria-live="polite">
          {log.map((l, i) => (
            <li key={`${l.t}-${i}`} className="border-l-2 border-red pl-2 font-timing text-sm leading-snug motion-safe:animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)]">
              <span className="font-semibold">{EVENT_NAME[l.type] ?? l.type}</span> <span className="text-smoke">lap {l.lap}</span>
              <br />
              <span className="text-smoke">{l.to.length ? `→ ${l.to.map((s) => AGENT_NAME[s]).join(', ')}` : '→ engineer alone'}</span>
            </li>
          ))}
          {!log.length && <li className="font-timing text-sm text-smoke">Lights out in a moment…</li>}
        </ol>
      </aside>
    </div>
  );
}
