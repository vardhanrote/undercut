'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';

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
}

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
    };
  };

  useEffect(() => {
    const w = window as unknown as { __undercutPerf?: (reset?: boolean) => PerfStats };
    w.__undercutPerf = (reset) => {
      const s = stats();
      if (reset) n.current = 0;
      return s;
    };
    if (!new URLSearchParams(window.location.search).has('perf')) return () => delete w.__undercutPerf;
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.className = 'pointer-events-none fixed left-1/2 top-3 z-50 -translate-x-1/2 whitespace-nowrap border-l-4 border-red bg-tarmac/90 px-3 py-1.5 font-mono text-base text-paper tabular';
    document.body.appendChild(el);
    overlay.current = el;
    const id = window.setInterval(() => {
      const s = stats();
      el.textContent = `PERF  ${s.fps.toFixed(0)} fps · p95 ${s.p95Ms.toFixed(1)} ms · >33ms ${s.over33} · ${s.drawCalls} calls · ${(s.triangles / 1000).toFixed(0)}k tris`;
    }, 500);
    return () => {
      window.clearInterval(id);
      el.remove();
      delete w.__undercutPerf;
    };
    // stats reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame(({ gl }) => {
    const now = performance.now();
    if (last.current) {
      buf.current[n.current % WINDOW] = now - last.current;
      n.current++;
    }
    last.current = now;
    info.current.calls = gl.info.render.calls;
    info.current.triangles = gl.info.render.triangles;
  });

  return null;
}
