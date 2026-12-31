'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DriveSession } from '@/lib/game/session';
import { token } from '@/lib/tokens';
import { Perception, type PerceptionSnapshot } from '@/lib/vision/perception';
import { FRAME, VIEW_H } from '@/lib/vision/sensors';

const KEY = 'undercut.vision';
const FEED = 192; // on-screen size of the stacked 320 x 320 feed

function loadOn(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

function saveOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the toggle just isn't remembered */
  }
}

const OFF: PerceptionSnapshot = {
  status: 'off',
  error: null,
  threads: 0,
  hz: 0,
  detMs: 0,
  segMs: 0,
  cars: [],
  ahead: null,
  behind: null,
  offTrack: false,
  excursions: 0,
  image: null,
  seg: null,
};
const noop = () => () => {};

/**
 * The vision toggle (V) and, while it is on, the sensor feed: what the two car cameras see,
 * the cars the tracker follows, the ground track-seg found, and whether the pit crew races on
 * the cameras or on the game's true state.
 */
export function VisionPanel({ session }: { session: DriveSession }) {
  const [on, setOn] = useState(false);
  const [perception, setPerception] = useState<Perception | null>(null);
  const [crew, setCrew] = useState(session.crewSees);

  useEffect(() => setOn(loadOn()), []);

  useEffect(() => {
    session.onUiKey = (code) => {
      if (code === 'KeyV') setOn((v) => (saveOn(!v), !v));
    };
    return () => {
      session.onUiKey = null;
    };
  }, [session]);

  useEffect(() => {
    if (!on) return;
    const p = new Perception(() => session.liveryCandidates());
    p.wantImage = true;
    p.start();
    session.perception = p;
    setPerception(p);
    return () => {
      p.stop();
      if (session.perception === p) session.perception = null;
      setPerception(null);
    };
  }, [on, session]);

  const snap = useSyncExternalStore(perception?.subscribe ?? noop, perception?.getSnapshot ?? (() => OFF), () => OFF);

  const toggle = () =>
    setOn((v) => {
      saveOn(!v);
      return !v;
    });
  const chooseCrew = (c: typeof crew) => {
    session.crewSees = c;
    setCrew(c);
  };

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        className="flex items-center gap-2 bg-asphalt/80 px-3 py-1.5 font-timing text-base text-signal backdrop-blur transition-colors duration-[var(--dur-wipe)] hover:bg-graphite focus-visible:outline focus-visible:outline-2 focus-visible:outline-red"
      >
        <span className={`h-2 w-2 rounded-full ${on && snap.status === 'ready' ? 'bg-red' : 'bg-graphite'}`} aria-hidden />
        {on ? 'Vision on' : 'Vision off'}
        <kbd className="ml-1 border border-graphite px-1 text-xs text-smoke">V</kbd>
      </button>
      {on && <Feed session={session} snap={snap} crew={crew} onCrew={chooseCrew} />}
    </>
  );
}

function Feed({
  session,
  snap,
  crew,
  onCrew,
}: {
  session: DriveSession;
  snap: PerceptionSnapshot;
  crew: DriveSession['crewSees'];
  onCrew: (c: DriveSession['crewSees']) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scratch = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const k = FEED / FRAME;
    ctx.fillStyle = token('tarmac');
    ctx.fillRect(0, 0, FEED, FEED);
    if (snap.image) {
      scratch.current ??= Object.assign(document.createElement('canvas'), { width: FRAME, height: FRAME });
      const s = scratch.current.getContext('2d')!;
      s.putImageData(new ImageData(new Uint8ClampedArray(snap.image), FRAME, FRAME), 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(scratch.current, 0, 0, FEED, FEED);
    }
    // Ground classes from track-seg, faint: kerbs red, run-off yellow, grass green.
    if (snap.seg) {
      const cell = FEED / 80;
      const fill = ['', '', token('red'), token('yellow'), token('green')];
      ctx.globalAlpha = 0.28;
      for (let y = 0; y < 80; y++) {
        for (let x = 0; x < 80; x++) {
          const v = snap.seg[y * 80 + x]!;
          if (v < 2) continue;
          ctx.fillStyle = fill[v]!;
          ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
        }
      }
      ctx.globalAlpha = 1;
    }
    // The seam between the two views.
    ctx.fillStyle = token('paper');
    ctx.fillRect(0, VIEW_H * k - 1, FEED, 2);
    // Tracked cars.
    ctx.font = `600 11px var(--font-timing), sans-serif`;
    for (const car of snap.cars) {
      const key = car === snap.ahead || car === snap.behind;
      const oy = car.view === 'front' ? 0 : VIEW_H;
      const x = car.box.x0 * k;
      const y = (car.box.y0 + oy) * k;
      const w = (car.box.x1 - car.box.x0) * k;
      const h = (car.box.y1 - car.box.y0) * k;
      ctx.lineWidth = key ? 2 : 1;
      ctx.strokeStyle = key ? token('red') : token('paper');
      ctx.strokeRect(x, y, w, h);
      if (key) {
        const label = `${car.code ?? '?'} ${Math.round(car.distanceM)} m`;
        const tw = ctx.measureText(label).width + 6;
        ctx.fillStyle = token('red');
        ctx.fillRect(x, Math.max(0, y - 14), tw, 13);
        ctx.fillStyle = token('paper');
        ctx.fillText(label, x + 3, Math.max(10, y - 4));
      }
    }
  }, [snap]);

  const score = session.sensorScore.summary();
  const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
  const status =
    snap.status === 'loading' ? 'Loading models…' : snap.status === 'error' ? `Vision failed: ${snap.error ?? 'unknown error'}` : `${snap.hz.toFixed(1)} Hz · ${Math.round(snap.detMs)} ms`;

  return (
    <section aria-label="Sensor feed" className="fixed bottom-[120px] left-[268px] hidden w-[208px] md:block bg-asphalt/90 p-2 text-signal backdrop-blur">
      <div className="mb-1.5 flex items-baseline justify-between font-timing text-sm">
        <span className="font-semibold">Car cameras</span>
        <span className="font-mono text-xs tabular-nums text-smoke">{status}</span>
      </div>
      <div className="relative" style={{ width: FEED, height: FEED }}>
        <canvas ref={canvas} width={FEED} height={FEED} className="block" />
        <span className="absolute left-1 top-1 bg-tarmac/70 px-1 font-timing text-[11px] text-paper">Front</span>
        <span className="absolute left-1 bg-tarmac/70 px-1 font-timing text-[11px] text-paper" style={{ top: FEED / 2 + 3 }}>
          Rear
        </span>
        {snap.offTrack && <span className="absolute right-1 top-1 bg-yellow px-1 font-timing text-[11px] font-semibold text-tarmac">Off track</span>}
      </div>
      <div className="mt-2 font-timing text-sm" role="radiogroup" aria-label="What the pit crew races on">
        <div className="mb-1 text-smoke">Pit crew races on</div>
        <div className="grid grid-cols-2">
          {(['cameras', 'timing'] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={crew === c}
              onClick={() => onCrew(c)}
              className={`px-2 py-1 transition-colors duration-[var(--dur-wipe)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-red ${
                crew === c ? 'bg-red text-paper' : 'bg-carbon text-signal hover:bg-graphite/60'
              }`}
            >
              {c === 'cameras' ? 'Cameras' : 'True data'}
            </button>
          ))}
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-1 text-center">
        <Stat label="Gap error" value={score.gapErrorS === null ? '–' : `${score.gapErrorS.toFixed(2)} s`} />
        <Stat label="Cars seen" value={pct(score.seenRate)} />
        <Stat label="Calls agree" value={pct(score.eventAgreement)} />
      </dl>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-carbon px-1 py-1">
      <dt className="font-timing text-[11px] leading-tight text-smoke">{label}</dt>
      <dd className="font-mono text-sm tabular-nums">{value}</dd>
    </div>
  );
}
