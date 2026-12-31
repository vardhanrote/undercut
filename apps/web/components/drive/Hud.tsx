'use client';

import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Compound } from '@undercut/sim';
import { CAMERA_LABEL } from '@/lib/game/camera';
import type { MiniState } from '@/lib/game/broadcast';
import type { BattleRow, DriveSession, HudSnapshot, SectorState } from '@/lib/game/session';
import { formatLapTime, mapGeometry } from '@/lib/track-geometry';

const SECTOR_BG: Record<SectorState, string> = {
  overall: 'bg-purple text-paper',
  personal: 'bg-green text-tarmac',
  slower: 'bg-yellow text-tarmac',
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

const COMPOUND: Record<Compound, { letter: string; colour: string; name: string }> = {
  soft: { letter: 'S', colour: 'var(--color-soft)', name: 'Soft' },
  medium: { letter: 'M', colour: 'var(--color-medium)', name: 'Medium' },
  hard: { letter: 'H', colour: 'var(--color-hard)', name: 'Hard' },
};

function TyreBadge({ compound, size = 'sm' }: { compound: Compound; size?: 'sm' | 'lg' }) {
  const c = COMPOUND[compound];
  const box = size === 'lg' ? 'h-8 w-8 text-sm border-[3px]' : 'h-4 w-4 text-[9px] border-2';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-tarmac font-timing font-bold leading-none text-paper ${box}`}
      style={{ borderColor: c.colour }}
      title={c.name}
    >
      {c.letter}
    </span>
  );
}

function TimingPanel({ h }: { h: HudSnapshot }) {
  const lap = Math.max(1, Math.min(h.totalLaps, h.lap));
  return (
    <div className="pointer-events-none absolute left-4 top-4 w-[300px] text-signal md:left-6 md:top-6">
      <div className="speed-cut flex items-center justify-between bg-asphalt/85 py-2 pl-4 pr-8 backdrop-blur">
        <span className="flex items-baseline gap-3">
          <span className="tabular text-2xl font-semibold leading-none">P{h.position}</span>
          <span className="font-timing text-lg font-semibold">
            {h.phase === 'finished' ? 'Finished' : h.phase === 'racing' ? `Lap ${lap}/${h.totalLaps}` : 'Grid'}
          </span>
        </span>
        {!h.lapValid && h.lap > 0 && <span className="font-timing text-sm text-red">Lap deleted</span>}
      </div>
      <div className="mt-1 bg-asphalt/75 px-4 py-3 backdrop-blur">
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
      <MiniStrip states={h.miniSectors} />
    </div>
  );
}

const MINI_COLOUR: Record<MiniState, string> = {
  overall: 'var(--color-purple)',
  personal: 'var(--color-green)',
  slower: 'var(--color-yellow)',
  idle: 'var(--color-graphite)',
};

/** The lap in 24 slices, each coloured as the player completes it. */
function MiniStrip({ states }: { states: MiniState[] }) {
  return (
    <div className="mt-1 flex h-1.5 gap-px" aria-hidden>
      {states.map((st, i) => (
        <span key={i} className="flex-1 transition-colors duration-200" style={{ background: MINI_COLOUR[st] }} />
      ))}
    </div>
  );
}

/** Timing tower: the running order with gaps to the leader and each car's tyre. */
function Tower({ h }: { h: HudSnapshot }) {
  const reduce = useReducedMotion();
  return (
    <ol className="pointer-events-none absolute left-4 top-[244px] w-[220px] text-signal md:left-6 md:top-[252px]" aria-label="Running order">
      {h.standings.map((r) => {
        const moved = r.moved;
        return (
        <motion.li
          key={r.id}
          layout={!reduce}
          transition={{ type: 'tween', duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className={`relative mb-px flex h-7 items-center gap-2 overflow-hidden pr-2 font-timing text-sm backdrop-blur ${
            r.isPlayer ? 'bg-red text-paper' : 'bg-asphalt/75'
          }`}
        >
          {moved && (
            <span
              className="absolute inset-y-0 left-0 w-full animate-[row-flash_1.2s_var(--ease-broadcast)_forwards]"
              style={{ background: moved === 'up' ? 'var(--color-green)' : 'var(--color-red)' }}
              aria-hidden
            />
          )}
          <span className="tabular relative w-7 text-center">{r.position}</span>
          <span className="relative h-4 w-1" style={{ background: r.colour }} />
          <span className="relative w-10 font-semibold">{r.code}</span>
          {r.inPit ? (
            <span className="relative ml-auto bg-yellow px-1.5 text-xs font-semibold text-tarmac">Pit</span>
          ) : (
            <span className={`tabular relative flex-1 text-right text-xs ${r.isPlayer ? 'text-paper/75' : 'text-smoke'}`}>{r.gap}</span>
          )}
          <TyreBadge compound={r.compound} />
        </motion.li>
        );
      })}
    </ol>
  );
}

const MODE_LABEL = { deploy: 'Deploy', balanced: 'Balanced', harvest: 'Harvest' } as const;

/** Battery gauge, energy mode (Q) and overtake mode (E). */
function Energy({ h }: { h: HudSnapshot }) {
  const e = h.energy;
  const colour = e.harvesting ? 'var(--color-harvest)' : 'var(--color-deploy)';
  return (
    <div className="flex w-36 flex-col gap-1 pb-1 font-timing text-xs text-smoke">
      <div className="flex justify-between">
        <span>Battery</span>
        <span className="tabular text-signal">{Math.round(e.store * 100)}%</span>
      </div>
      <div className="h-2 bg-graphite">
        <div className="h-full origin-left transition-colors duration-150" style={{ background: colour, transform: `scaleX(${e.store})` }} />
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-1">
        <span className="text-signal">{MODE_LABEL[e.mode]}</span>
        <span
          className={`px-1.5 font-semibold transition-colors duration-150 ${
            e.overtake ? 'bg-deploy text-tarmac' : e.overtakeReady ? 'bg-deploy/25 text-signal' : 'text-graphite'
          }`}
        >
          Overtake
        </span>
      </div>
    </div>
  );
}

function Dash({ h }: { h: HudSnapshot }) {
  return (
    <div className="pointer-events-none absolute bottom-5 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 text-signal">
      <ShiftLights frac={h.rpmFrac} />
      <div className="flex items-end gap-5 rounded-sm bg-asphalt/80 px-6 py-3 backdrop-blur">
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
              h.drsOpen ? 'bg-green text-tarmac' : h.drsZone ? 'bg-graphite text-signal' : 'text-graphite'
            }`}
          >
            DRS
          </span>
        </div>
        <div className="h-16 border-l border-graphite" />
        <Energy h={h} />
        <TyreWidget h={h} />
      </div>
    </div>
  );
}

/**
 * Four tyres seen from above, lit by how hard each axle is working (share of its grip),
 * with the compound, tyre life left and laps on the set.
 */
function TyreWidget({ h }: { h: HudSnapshot }) {
  const t = h.tyre;
  const c = COMPOUND[t.compound];
  const tyre = (load: number) => {
    const k = Math.max(0, Math.min(1, (load - 0.4) / 0.65));
    return {
      background: `color-mix(in srgb, ${c.colour} ${Math.round(18 + k * 82)}%, var(--color-graphite))`,
      boxShadow: k > 0.85 ? `0 0 10px ${c.colour}` : 'none',
    };
  };
  return (
    <div className="flex items-center gap-3 pb-1" title={`${c.name} tyres`}>
      <div className="grid grid-cols-[10px_14px_10px] grid-rows-[16px_8px_18px] gap-x-0.5" aria-hidden>
        <span className="rounded-[2px]" style={tyre(t.loadFront)} />
        <span />
        <span className="rounded-[2px]" style={tyre(t.loadFront)} />
        <span />
        <span className="mx-auto w-1 bg-graphite" />
        <span />
        <span className="rounded-[2px]" style={tyre(t.loadRear)} />
        <span />
        <span className="rounded-[2px]" style={tyre(t.loadRear)} />
      </div>
      <div className="flex flex-col items-start gap-0.5 font-timing text-xs text-smoke">
        <TyreBadge compound={t.compound} />
        <span className="tabular text-signal">{Math.round((1 - t.wear) * 100)}%</span>
        <span>{t.laps === 1 ? '1 lap' : `${t.laps} laps`}</span>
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

function MiniMap({ session, minis }: { session: DriveSession; minis: MiniState[] }) {
  const geo = useMemo(() => mapGeometry(session.track.data, 400, 24, 4), [session]);
  const slices = useMemo(() => {
    const n = minis.length;
    const pts = geo.points;
    return Array.from({ length: n }, (_, k) => {
      const a = Math.floor((k / n) * pts.length);
      const b = Math.min(pts.length - 1, Math.floor(((k + 1) / n) * pts.length));
      const seg = pts.slice(a, b + 1);
      if (k === n - 1) seg.push(pts[0]!);
      return `M${seg.map((p) => p.join(',')).join('L')}`;
    });
  }, [geo, minis.length]);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  useEffect(() => {
    let raf = 0;
    const step = session.track.data.stepM * 4;
    const tick = () => {
      for (const c of session.race.cars) {
        const i = Math.floor(c.pos.s / step) % geo.points.length;
        const [x, y] = geo.points[i]!;
        dots.current[c.id]?.setAttribute('cx', String(x));
        dots.current[c.id]?.setAttribute('cy', String(y));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [session, geo]);
  return (
    <div className="pointer-events-none absolute right-4 top-4 w-48 bg-asphalt/70 p-2 backdrop-blur md:right-6 md:top-6 md:w-56">
      <svg viewBox={geo.viewBox} className="w-full" aria-label="Track map">
        <path d={geo.path} fill="none" stroke="var(--color-signal)" strokeOpacity={0.7} strokeWidth={8} strokeLinejoin="round" />
        {slices.map((d, k) =>
          minis[k] === 'idle' ? null : (
            <path key={k} d={d} fill="none" stroke={MINI_COLOUR[minis[k]!]} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
          ),
        )}
        {session.teams.map((t, i) =>
          i === 0 ? null : (
            <circle key={t.id} ref={(el) => void (dots.current[i] = el)} r={9} fill={t.livery.primary} stroke="var(--color-carbon)" strokeWidth={3} />
          ),
        )}
        <circle ref={(el) => void (dots.current[0] = el)} r={13} fill="var(--color-red)" stroke="var(--color-signal)" strokeWidth={4} />
      </svg>
      <p className="mt-1 truncate px-1 font-timing text-sm text-smoke">{session.track.data.name}</p>
    </div>
  );
}

function StartLights({ h }: { h: HudSnapshot }) {
  if (h.phase === 'racing' || h.phase === 'finished') return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[18%] flex flex-col items-center gap-6">
      <div className="flex gap-3 rounded-sm bg-tarmac p-4 shadow-lg">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            {[0, 1].map((r) => (
              <span
                key={r}
                className="h-9 w-9 rounded-full transition-[background,box-shadow] duration-75 md:h-11 md:w-11"
                style={
                  i < h.lightsOn
                    ? { background: 'var(--color-red)', boxShadow: '0 0 24px var(--color-red)' }
                    : { background: 'var(--color-tarmac-lift)' }
                }
              />
            ))}
          </div>
        ))}
      </div>
      {h.phase === 'ready' && (
        <div className="bg-asphalt/85 px-6 py-4 text-center backdrop-blur">
          <p className="text-2xl font-semibold italic">Press any drive key to start</p>
          <p className="mt-2 font-timing text-base text-smoke">
            {h.totalLaps} laps against seven rivals. Arrow keys or WASD to drive, Space for DRS in the zones.
            <br />Q switches the energy mode, hold E for overtake mode within a second of the car ahead.
            <br />B calls you into the pits (press again to pick the tyre), C changes camera, M toggles sound, R resets the car, hold T to talk to the crew, P opens the pit wall.
          </p>
        </div>
      )}
    </div>
  );
}

/** Appears when a car is within a second of the player, ahead or behind. */
function Battle({ h }: { h: HudSnapshot }) {
  const b = h.battle;
  if (!b) return null;
  const rows: [BattleRow, 'ahead' | 'behind'][] = [];
  if (b.ahead) rows.push([b.ahead, 'ahead']);
  if (b.behind) rows.push([b.behind, 'behind']);
  return (
    <div className="pointer-events-none absolute right-4 top-[300px] w-[280px] text-signal md:right-6 md:top-[332px]" aria-live="polite">
      <div className="speed-cut bg-red text-paper py-1 pl-3 pr-6 font-timing text-sm font-semibold">Battle</div>
      {rows.map(([r, side]) => {
        const attacking = side === 'ahead' ? r.closing > 0.02 : false;
        const defending = side === 'behind' ? r.closing > 0.02 : false;
        return (
          <div key={side} className="flex items-center gap-2 bg-asphalt/85 px-3 py-2 font-timing backdrop-blur">
            <span className="w-12 text-xs text-smoke">{side === 'ahead' ? 'Ahead' : 'Behind'}</span>
            <span className="h-4 w-1" style={{ background: r.colour }} />
            <span className="w-10 font-semibold">{r.code}</span>
            <span className="tabular flex-1 text-right text-base">{r.gap.toFixed(2)}</span>
            <span
              className={`tabular w-[4.5rem] text-right text-xs ${attacking ? 'text-green' : defending ? 'text-red' : 'text-smoke'}`}
              title="Change in gap per lap"
            >
              {Math.abs(r.closing) < 0.02 ? 'steady' : `${r.closing > 0 ? '−' : '+'}${Math.abs(r.closing).toFixed(2)}/lap`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** The moment the lights go out: a red banner wipes across, then clears. */
function LightsOut({ h }: { h: HudSnapshot }) {
  if (h.phase !== 'racing' || h.raceClock > 1.6) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[22%] flex justify-center">
      <div className="speed-cut animate-[lights-out_1.6s_var(--ease-broadcast)_forwards] display bg-red px-10 py-3 text-5xl text-paper md:text-6xl">
        Lights out
      </div>
    </div>
  );
}

const PIT_PHASE = { entry: 'Pit entry', lane: 'Pit limiter, 80 km/h', stop: 'Tyres going on', exit: 'Pit exit' } as const;

/** The box call (B) and the car's progress through the pit lane. */
function PitPanel({ h }: { h: HudSnapshot }) {
  const p = h.pit;
  if (p.phase) {
    return (
      <div className="pointer-events-none absolute bottom-14 left-4 flex items-center gap-3 bg-yellow py-2 pl-4 pr-8 font-timing text-lg font-semibold text-tarmac speed-cut md:left-6" aria-live="polite">
        {PIT_PHASE[p.phase]}
      </div>
    );
  }
  if (!p.request) return null;
  const c = COMPOUND[p.request];
  return (
    <div className="pointer-events-none absolute bottom-14 left-4 flex items-center gap-3 bg-asphalt/90 py-2 pl-3 pr-8 font-timing text-signal backdrop-blur speed-cut md:left-6" aria-live="polite">
      <span className="bg-red text-paper px-2 py-0.5 text-lg font-bold italic">Box</span>
      <TyreBadge compound={p.request} size="lg" />
      <span className="text-base">
        {c.name}s at the end of this lap
        <span className="block text-xs text-smoke">B to change tyre or cancel</span>
      </span>
    </div>
  );
}

/** Briefly names the camera after C switches it. */
function CameraChip({ h }: { h: HudSnapshot }) {
  const mode = h.cameraMode;
  const [seen, setSeen] = useState(mode);
  const [show, setShow] = useState(false);
  if (seen !== mode) {
    setSeen(mode);
    setShow(true);
  }
  if (!show) return null;
  return (
    <div
      key={mode}
      className="pointer-events-none absolute bottom-16 right-4 animate-[chip-fade_1.8s_ease-out_forwards] bg-asphalt/85 px-3 py-1.5 font-timing text-base text-signal backdrop-blur md:right-6"
    >
      {CAMERA_LABEL[mode]} camera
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
            t.kind === 'warning' ? 'bg-yellow text-tarmac' : t.kind === 'best' ? 'bg-purple text-paper' : 'bg-asphalt/90 text-signal'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Classification after the player takes the flag. */
function Results({ h, onDebrief }: { h: HudSnapshot; onDebrief?: () => void }) {
  if (!h.results) return null;
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-asphalt/55 backdrop-blur-[2px]">
      <section className="w-[560px] max-w-[94vw] animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] text-signal" aria-label="Race result">
        <header className="speed-cut flex items-baseline justify-between bg-red px-5 py-3 text-paper">
          <h2 className="display text-3xl">Race result</h2>
          <span className="font-timing text-lg">You finished P{h.position}</span>
        </header>
        <ol className="bg-asphalt/90">
          {h.results.map((r) => (
            <li
              key={r.code}
              className={`grid grid-cols-[2.5rem_4px_3.5rem_1fr_6.5rem_5.5rem] items-center gap-3 px-4 py-1.5 font-timing ${r.isPlayer ? 'bg-red text-paper' : ''}`}
            >
              <span className="tabular text-lg">{r.position}</span>
              <span className="h-5 w-1" style={{ background: r.colour }} />
              <span className="font-semibold">{r.code}</span>
              <span className={`truncate text-sm ${r.isPlayer ? 'text-paper/75' : 'text-smoke'}`}>{r.team}</span>
              <span className="tabular text-right text-sm">{r.time}</span>
              <span className={`tabular text-right text-sm ${r.isPlayer ? 'text-paper/75' : 'text-smoke'}`}>
                {r.bestLap ? formatLapTime(r.bestLap) : '-'}
              </span>
            </li>
          ))}
        </ol>
        <div className="flex items-center justify-between bg-asphalt/90 px-4 pb-3 pt-1">
          {onDebrief ? (
            <button type="button" onClick={onDebrief} className="speed-cut bg-red py-2 pl-4 pr-7 font-timing text-paper hover:bg-red-deep">
              Watch the debrief
            </button>
          ) : (
            <span />
          )}
          <span className="font-timing text-xs text-smoke">Last column: best lap</span>
        </div>
      </section>
    </div>
  );
}

export function Hud({ session, onDebrief, debriefOpen }: { session: DriveSession; onDebrief?: () => void; debriefOpen?: boolean }) {
  const h = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return (
    <>
      <TimingPanel h={h} />
      <Tower h={h} />
      <MiniMap session={session} minis={h.miniSectors} />
      <Battle h={h} />
      <Toasts h={h} />
      <StartLights h={h} />
      <LightsOut h={h} />
      <CameraChip h={h} />
      <PitPanel h={h} />
      <Dash h={h} />
      {!debriefOpen && <Results h={h} onDebrief={onDebrief} />}
    </>
  );
}
