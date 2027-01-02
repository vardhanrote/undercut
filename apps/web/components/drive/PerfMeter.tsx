'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { setSpans, takeSpans, type SpanName } from '@/lib/perf/spans';

const WINDOW = 600; // about 10 s at 60 fps

export interface PerfStats {
  frames: number;
  fps: number;
  /** Frame times in ms. */
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  /** Frames over 33 ms (a visible hitch at 60 fps) and over 50 ms. */
  over33: number;
  over50: number;
  drawCalls: number;
  triangles: number;
  /**
   * With `?perf`: where the time went in the last slow frames (over 33 ms). `other` is what
   * none of our spans covers: garbage collection, the GPU catching up, the browser.
   */
  slow: SlowFrame[];
  /** Average ms per bucket over those slow frames. */
  slowAvg: Record<SpanName | 'other', number> & { ms: number };
}

export interface SlowFrame extends Record<SpanName | 'other', number> {
  ms: number;
}

const SLOW_MS = 33.4;
const KEEP_SLOW = 30;
const FRAME_MS = 1000 / 60;

/**
 * Frame-time meter. Always collects (a ring buffer, no allocation per frame) and exposes
 * window.__undercutPerf(); `?perf` in the URL also shows a small overlay.
 */
export function PerfMeter() {
  const buf = useRef(new Float32Array(WINDOW));
  const n = useRef(0);
  const last = useRef(0);
  const info = useRef({ calls: 0, triangles: 0 });
  const overlay = useRef<HTMLDivElement | null>(null);
  const slow = useRef<SlowFrame[]>([]);
  const frameSpans = useRef<Record<SpanName, number>>({ sim: 0, draw: 0, hud: 0, radio: 0 });
  const gl = useThree((s) => s.gl);

  const stats = (): PerfStats => {
    const count = Math.min(n.current, WINDOW);
    const xs = Array.from(buf.current.subarray(0, count)).sort((a, b) => a - b);
    const q = (p: number) => xs[Math.min(count - 1, Math.floor(p * count))] ?? 0;
    const sum = xs.reduce((a, b) => a + b, 0);
    const avg = count ? sum / count : 0;
    return {
      frames: n.current,
      fps: avg ? 1000 / avg : 0,
      avgMs: avg,
      p50Ms: q(0.5),
      p95Ms: q(0.95),
      p99Ms: q(0.99),
      over33: xs.filter((x) => x > 33.4).length,
      over50: xs.filter((x) => x > 50).length,
      drawCalls: info.current.calls,
      triangles: info.current.triangles,
      slow: slow.current.slice(),
      slowAvg: average(slow.current),
    };
  };

  useEffect(() => {
    const w = window as unknown as { __undercutPerf?: (reset?: boolean) => PerfStats };
    w.__undercutPerf = (reset) => {
      const s = stats();
      if (reset) {
        n.current = 0;
        slow.current = [];
      }
      return s;
    };
    if (!new URLSearchParams(window.location.search).has('perf')) return () => delete w.__undercutPerf;
    setSpans(true);
    // Time every draw: r3f calls gl.render once a frame (the sensor cameras add theirs).
    const render = gl.render.bind(gl);
    gl.render = (scene, camera) => {
      const t = performance.now();
      render(scene, camera);
      frameSpans.current.draw += performance.now() - t;
    };
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.className = 'pointer-events-none fixed left-1/2 top-3 z-50 -translate-x-1/2 border-l-4 border-red bg-tarmac/90 px-3 py-1.5 font-mono text-base text-paper tabular whitespace-pre';
    document.body.appendChild(el);
    overlay.current = el;
    const id = window.setInterval(() => {
      const s = stats();
      const a = s.slowAvg;
      const why = a.ms
        ? `\nslow ${s.slow.length}, avg ${a.ms.toFixed(0)} ms: sim ${a.sim.toFixed(1)} · draw ${a.draw.toFixed(1)} · hud ${a.hud.toFixed(1)} · radio ${a.radio.toFixed(1)} · other ${a.other.toFixed(1)}`
        : '\nno slow frames yet';
      el.textContent = `PERF  ${s.fps.toFixed(0)} fps · p95 ${s.p95Ms.toFixed(1)} ms · >33ms ${s.over33} · ${s.drawCalls} calls · ${(s.triangles / 1000).toFixed(0)}k tris${why}`;
    }, 500);
    return () => {
      window.clearInterval(id);
      setSpans(false);
      gl.render = render;
      el.remove();
      delete w.__undercutPerf;
    };
    // stats reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl]);

  useFrame(({ gl }) => {
    const now = performance.now();
    if (last.current) {
      const ms = now - last.current;
      buf.current[n.current % WINDOW] = ms;
      n.current++;
      if (overlay.current) {
        // Draw time lands on the frame being measured; the rest comes from the span buckets.
        const f = frameSpans.current;
        const draw = f.draw;
        f.draw = 0;
        const b = takeSpans(f);
        b.draw += draw;
        if (ms > SLOW_MS) {
          const ours = b.sim + b.draw + b.hud + b.radio;
          // A frame that misses one refresh still waited ~16.7 ms for it: don't call that "other".
          slow.current.push({ ms, sim: b.sim, draw: b.draw, hud: b.hud, radio: b.radio, other: Math.max(0, ms - FRAME_MS - ours) });
          if (slow.current.length > KEEP_SLOW) slow.current.shift();
        }
        b.draw = 0;
      }
    }
    last.current = now;
    info.current.calls = gl.info.render.calls;
    info.current.triangles = gl.info.render.triangles;
  });

  return null;
}

function average(xs: SlowFrame[]): PerfStats['slowAvg'] {
  const out = { ms: 0, sim: 0, draw: 0, hud: 0, radio: 0, other: 0 };
  if (!xs.length) return out;
  for (const x of xs) for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] += x[k];
  for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] /= xs.length;
  return out;
}
