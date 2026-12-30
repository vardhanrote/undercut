'use client';

import { useEffect, useMemo, useRef } from 'react';
import { TRACKS, type TrackId } from '@undercut/data';
import { distanceAt, formatLapTime, lapReplay, mapGeometry } from '@/lib/track-geometry';

const EVERY = 2;
const TRAIL_M = 260;
const HOLD_S = 3;

function subPath(points: [number, number][], from: number, to: number) {
  const seg: [number, number][] = [];
  const n = points.length;
  for (let i = from; ; i = (i + 1) % n) {
    seg.push(points[i]!);
    if (i === to || seg.length > n) break;
  }
  return `M${seg.map((p) => p.join(',')).join('L')}`;
}

/**
 * The real pole lap, replayed from telemetry: a car marker runs the circuit outline at the
 * recorded speed while speed, inputs, sectors and the lap clock update live.
 */
export function HeroLap({ trackId }: { trackId: TrackId }) {
  const track = TRACKS[trackId];
  const geo = useMemo(() => mapGeometry(track, 1000, 60, EVERY), [track]);
  const replay = useMemo(() => lapReplay(track), [track]);
  const ptStep = track.stepM * EVERY;

  const corners = useMemo(() => {
    const cx = geo.width / 2;
    const cy = geo.height / 2;
    return track.corners.map((c) => {
      const i = Math.round(c.s / ptStep) % geo.points.length;
      const [x, y] = geo.points[i]!;
      const dx = x - cx;
      const dy = y - cy;
      const len = Math.hypot(dx, dy) || 1;
      return { label: `${c.number}${c.letter}`, x: x + (dx / len) * 34, y: y + (dy / len) * 34 };
    });
  }, [geo, track, ptStep]);

  const drs = useMemo(
    () =>
      track.drsZones.map((z) =>
        subPath(geo.points, Math.floor(z.start / ptStep) % geo.points.length, Math.floor(z.end / ptStep) % geo.points.length),
      ),
    [geo, track, ptStep],
  );

  const speedPath = useMemo(() => {
    const max = 360;
    const w = 1000;
    const h = 120;
    const pts = replay.speedKph.map((v, i) => `${((i / (replay.speedKph.length - 1)) * w).toFixed(1)},${(h - (v / max) * h).toFixed(1)}`);
    return { line: `M${pts.join('L')}`, area: `M0,${h}L${pts.join('L')}L${w},${h}Z` };
  }, [replay]);

  const trailRef = useRef<SVGPathElement>(null);
  const carRef = useRef<SVGGElement>(null);
  const cursorRef = useRef<SVGLineElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const throttleRef = useRef<HTMLDivElement>(null);
  const brakeRef = useRef<HTMLDivElement>(null);
  const sectorRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sectorTimeRefs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { lengthM } = track;
    const ends = [replay.sectorTimes[0], replay.sectorTimes[0] + replay.sectorTimes[1], replay.lapTime];
    let raf = 0;
    let start = performance.now();

    const render = (t: number) => {
      const lapT = Math.min(t, replay.lapTime);
      const s = distanceAt(replay, lapT, lengthM) % lengthM;
      const i = Math.floor(s / ptStep) % geo.points.length;
      const pt = geo.points[i];
      if (!pt) return; // e.g. a hot reload swapped the geometry under a running frame
      const [x, y] = pt;
      carRef.current?.setAttribute('transform', `translate(${x} ${y})`);
      trailRef.current?.setAttribute('stroke-dashoffset', String(-(s - TRAIL_M)));
      const k = Math.min(replay.speedKph.length - 1, Math.floor(s / track.reference.stepM));
      if (speedRef.current) speedRef.current.textContent = String(Math.round(replay.speedKph[k]!));
      if (clockRef.current) clockRef.current.textContent = formatLapTime(lapT);
      if (throttleRef.current) throttleRef.current.style.transform = `scaleX(${track.reference.throttle[k] ?? 0})`;
      if (brakeRef.current) brakeRef.current.style.transform = `scaleX(${track.reference.brake[k] ?? 0})`;
      cursorRef.current?.setAttribute('transform', `translate(${((s / lengthM) * 1000).toFixed(1)} 0)`);
      ends.forEach((end, n) => {
        const done = lapT >= end;
        const box = sectorRefs.current[n];
        if (box) box.dataset.state = done ? 'done' : lapT >= (ends[n - 1] ?? 0) ? 'live' : 'idle';
        const label = sectorTimeRefs.current[n];
        if (label) label.textContent = done ? replay.sectorTimes[n]!.toFixed(3) : '';
      });
    };

    if (reduce) {
      render(replay.lapTime);
      return;
    }
    const frame = (now: number) => {
      let t = (now - start) / 1000;
      if (t > replay.lapTime + HOLD_S) {
        start = now;
        t = 0;
      }
      render(t);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [geo, replay, track, ptStep]);

  return (
    <figure className="relative flex h-full w-full flex-col gap-4">
      <div className="relative min-h-0 flex-1">
        <svg viewBox={geo.viewBox} className="h-full w-full" aria-label={`${track.name} circuit map`}>
          <path d={geo.path} fill="none" stroke="var(--color-graphite)" strokeWidth={22} strokeLinejoin="round" />
          <path d={geo.path} fill="none" stroke="var(--color-asphalt)" strokeWidth={14} strokeLinejoin="round" />
          {drs.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="var(--color-deploy)" strokeOpacity={0.55} strokeWidth={3} strokeDasharray="2 6" />
          ))}
          <path
            ref={trailRef}
            d={geo.path}
            pathLength={track.lengthM}
            fill="none"
            stroke="var(--color-red)"
            strokeWidth={8}
            strokeLinecap="round"
            strokeDasharray={`${TRAIL_M} ${track.lengthM}`}
            style={{ filter: 'drop-shadow(0 0 10px var(--color-red))' }}
          />
          {corners.map((c) => (
            <text
              key={c.label}
              x={c.x}
              y={c.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="var(--color-smoke)"
              style={{ fontFamily: 'var(--font-barlow)', fontSize: 22, fontWeight: 600 }}
            >
              {c.label}
            </text>
          ))}
          <g ref={carRef}>
            <circle r={18} fill="var(--color-red)" opacity={0.25} />
            <circle r={8} fill="var(--color-signal)" stroke="var(--color-red)" strokeWidth={3} />
          </g>
        </svg>
      </div>

      <div className="grid grid-cols-[auto_1fr] items-end gap-x-8 gap-y-3">
        <div className="flex items-baseline gap-2">
          <span ref={speedRef} className="tabular text-5xl font-medium leading-none text-signal">0</span>
          <span className="font-timing text-lg text-smoke">km/h</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-3 font-timing text-sm text-smoke">
            <span className="w-14">Throttle</span>
            <div className="h-1.5 flex-1 bg-graphite">
              <div ref={throttleRef} className="h-full origin-left bg-green" />
            </div>
          </div>
          <div className="flex items-center gap-3 font-timing text-sm text-smoke">
            <span className="w-14">Brake</span>
            <div className="h-1.5 flex-1 bg-graphite">
              <div ref={brakeRef} className="h-full origin-left bg-red" />
            </div>
          </div>
        </div>

        <span ref={clockRef} className="tabular text-2xl text-signal">0:00.000</span>
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((n) => (
            <div
              key={n}
              ref={(el) => {
                sectorRefs.current[n] = el;
              }}
              data-state="idle"
              className="speed-cut flex h-8 items-center justify-between bg-asphalt px-3 font-timing text-sm text-smoke transition-colors duration-200 data-[state=done]:bg-purple data-[state=done]:text-paper data-[state=live]:bg-graphite data-[state=live]:text-signal"
            >
              <span>Sector {n + 1}</span>
              <span
                className="tabular text-xs"
                ref={(el) => {
                  sectorTimeRefs.current[n] = el;
                }}
              />
            </div>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 1000 120" preserveAspectRatio="none" className="h-16 w-full" aria-hidden>
        <path d={speedPath.area} fill="var(--color-red)" fillOpacity={0.12} />
        <path d={speedPath.line} fill="none" stroke="var(--color-red)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <line ref={cursorRef} x1={0} x2={0} y1={0} y2={120} stroke="var(--color-signal)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="font-timing text-sm text-smoke">
        {track.name}: the 2025 qualifying pole lap, replayed from its telemetry. Every number on this panel is real data.
      </figcaption>
    </figure>
  );
}
