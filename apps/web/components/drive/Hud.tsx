'use client';

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { DriveSession, HudSnapshot, SectorState } from '@/lib/game/session';
import { formatLapTime, mapGeometry } from '@/lib/track-geometry';

const SECTOR_BG: Record<SectorState, string> = {
  overall: 'bg-purple text-signal',
  personal: 'bg-green text-carbon',
  slower: 'bg-yellow text-carbon',
  live: 'bg-graphite text-signal',
  idle: 'bg-asphalt/80 text-smoke',
};

/** 15 shift lights: 5 green, 5 red, 5 blue at the limiter, as on a real steering wheel. */
function ShiftLights({ frac }: { frac: number }) {
  const lit = Math.max(0, Math.min(15, Math.round(((frac - 0.55) / 0.42) * 15)));
  const colour = (i: number) => (i < 5 ? 'var(--color-green)' : i < 10 ? 'var(--color-red)' : 'var(--color-deploy)');
  return (
    <div className="flex gap-1" aria-hidden>
      {Array.from({ length: 15 }, (_, i) => (
        <span
          key={i}
          className="h-2.5 w-2.5 rounded-full"
          style={{ background: i < lit ? colour(i) : 'var(--color-graphite)', boxShadow: i < lit ? `0 0 8px ${colour(i)}` : 'none' }}
        />
      ))}
    </div>
  );
}

function TimingPanel({ h }: { h: HudSnapshot }) {
  return (
    <div className="pointer-events-none absolute left-4 top-4 w-[300px] text-signal md:left-6 md:top-6">
      <div className="speed-cut flex items-center justify-between bg-carbon/85 px-4 py-2 backdrop-blur">
        <span className="font-timing text-lg font-semibold">{h.lap > 0 ? `Lap ${h.lap}` : 'Out lap'}</span>
        {!h.lapValid && h.lap > 0 && <span className="font-timing text-sm text-red">Lap deleted</span>}
      </div>
      <div className="mt-1 bg-carbon/75 px-4 py-3 backdrop-blur">
        <div className={`tabular text-3xl ${h.lapValid ? '' : 'text-smoke line-through decoration-red'}`}>
          {formatLapTime(h.currentLapTime)}
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 font-timing text-sm">
          <dt className="text-smoke">Last</dt>
          <dd className="tabular text-right">{h.lastLapTime ? formatLapTime(h.lastLapTime) : '-'}</dd>
          <dt className="text-smoke">Best</dt>
          <dd className="tabular text-right text-purple">{h.bestLapTime ? formatLapTime(h.bestLapTime) : '-'}</dd>
        </dl>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-1">
        {h.sectors.map((s, i) => (
          <div key={i} className={`flex h-9 flex-col justify-center px-2 transition-colors duration-200 ${SECTOR_BG[s.state]}`}>
            <span className="font-timing text-[11px] leading-none opacity-80">Sector {i + 1}</span>
            <span className="tabular text-sm leading-tight">{s.time != null ? s.time.toFixed(3) : ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Dash({ h }: { h: HudSnapshot }) {
  return (
    <div className="pointer-events-none absolute bottom-5 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 text-signal">
      <ShiftLights frac={h.rpmFrac} />
      <div className="flex items-end gap-5 rounded-sm bg-carbon/80 px-6 py-3 backdrop-blur">
        <div className="flex w-24 flex-col items-end">
          <span className="tabular text-5xl leading-none">{Math.round(h.speedKph)}</span>
          <span className="font-timing text-sm text-smoke">km/h</span>
        </div>
        <div className="flex h-16 w-14 items-center justify-center border-x border-graphite">
          <span className="tabular text-5xl leading-none">{h.speedKph < 1 && h.phase !== 'racing' ? 'N' : h.gear}</span>
        </div>
        <div className="flex w-32 flex-col gap-1.5 pb-1">
          <Bar label="Throttle" value={h.throttle} colour="var(--color-green)" />
          <Bar label="Brake" value={h.brake} colour="var(--color-red)" />
          <span
            className={`mt-0.5 self-start px-2 font-timing text-sm font-semibold transition-colors duration-150 ${
              h.drsOpen ? 'bg-green text-carbon' : h.drsZone ? 'bg-graphite text-signal' : 'text-graphite'
            }`}
          >
            DRS
          </span>
        </div>
      </div>
    </div>
  );
}

function Bar({ label, value, colour }: { label: string; value: number; colour: string }) {
  return (
    <div className="flex items-center gap-2 font-timing text-xs text-smoke">
      <span className="w-12">{label}</span>
      <div className="h-1.5 flex-1 bg-graphite">
        <div className="h-full origin-left" style={{ background: colour, transform: `scaleX(${value})` }} />
      </div>
    </div>
  );
}

function MiniMap({ session }: { session: DriveSession }) {
  const geo = useMemo(() => mapGeometry(session.track.data, 400, 24, 4), [session]);
  const dot = useRef<SVGCircleElement>(null);
  useEffect(() => {
    let raf = 0;
    const step = session.track.data.stepM * 4;
    const tick = () => {
      const i = Math.floor(session.car.pos.s / step) % geo.points.length;
      const [x, y] = geo.points[i]!;
      dot.current?.setAttribute('cx', String(x));
      dot.current?.setAttribute('cy', String(y));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [session, geo]);
  return (
    <div className="pointer-events-none absolute right-4 top-4 w-48 bg-carbon/70 p-2 backdrop-blur md:right-6 md:top-6 md:w-56">
      <svg viewBox={geo.viewBox} className="w-full" aria-label="Track map">
        <path d={geo.path} fill="none" stroke="var(--color-signal)" strokeOpacity={0.7} strokeWidth={8} strokeLinejoin="round" />
        <circle ref={dot} r={12} fill="var(--color-red)" stroke="var(--color-signal)" strokeWidth={4} />
      </svg>
      <p className="mt-1 truncate px-1 font-timing text-sm text-smoke">{session.track.data.name}</p>
    </div>
  );
}

function StartLights({ h }: { h: HudSnapshot }) {
  if (h.phase === 'racing') return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[18%] flex flex-col items-center gap-6">
      <div className="flex gap-3 rounded-sm bg-carbon/90 p-4">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            {[0, 1].map((r) => (
              <span
                key={r}
                className="h-9 w-9 rounded-full transition-[background,box-shadow] duration-75 md:h-11 md:w-11"
                style={
                  i < h.lightsOn
                    ? { background: 'var(--color-red)', boxShadow: '0 0 24px var(--color-red)' }
                    : { background: 'var(--color-asphalt)' }
                }
              />
            ))}
          </div>
        ))}
      </div>
      {h.phase === 'ready' && (
        <div className="bg-carbon/85 px-6 py-4 text-center backdrop-blur">
          <p className="text-2xl font-semibold italic">Press any drive key to start</p>
          <p className="mt-2 font-timing text-base text-smoke">
            Arrow keys or WASD to drive. Space opens DRS in the zones. R resets the car to the track.
          </p>
        </div>
      )}
    </div>
  );
}

function Toasts({ h }: { h: HudSnapshot }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-24 flex flex-col items-center gap-2" aria-live="polite">
      {h.toasts.map((t) => (
        <div
          key={t.id}
          className={`speed-cut animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] px-5 py-2 font-timing text-lg font-semibold ${
            t.kind === 'warning' ? 'bg-yellow text-carbon' : t.kind === 'best' ? 'bg-purple text-signal' : 'bg-carbon/90 text-signal'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Hud({ session }: { session: DriveSession }) {
  const h = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return (
    <>
      <TimingPanel h={h} />
      <MiniMap session={session} />
      <Toasts h={h} />
      <StartLights h={h} />
      <Dash h={h} />
    </>
  );
}
