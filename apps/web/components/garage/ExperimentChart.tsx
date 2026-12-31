'use client';

import { useState } from 'react';
import { SETUP_FIELDS } from '@undercut/sim';
import type { Experiment } from '@/lib/garage/types';
import { formatSetting } from './SetupSheet';

const W = 640;
const H = 230;
const PAD = { l: 54, r: 16, t: 14, b: 30 };

/**
 * What was tried: each experiment's stint pace with its noise (two standard errors), kept
 * ones in timing green, reverted ones hollow, and the best-so-far as a red step line.
 * Faster is higher up (the axis runs from slow at the bottom to fast at the top).
 */
export function ExperimentChart({ log, budget, running }: { log: readonly Experiment[]; budget: number; running: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!log.length) return null;
  const base = log[0]!.stats.stintPace;
  const err = (e: Experiment) => (2 * e.stats.sdLap) / Math.sqrt(Math.max(1, e.stats.laps.length));
  const vals = log.map((e) => e.stats.stintPace);
  const lo = Math.min(...log.map((e) => e.stats.stintPace - err(e))) - 0.1;
  // Cap the top so one experiment that went off the track can't flatten the rest.
  const hi = Math.min(Math.max(...log.map((e) => e.stats.stintPace + err(e))), base + 1.2) + 0.1;
  const x = (n: number) => PAD.l + (n / Math.max(1, budget)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + ((Math.min(v, hi) - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const ticks = niceTicks(lo, hi, 4);

  let best = base;
  const step: string[] = [`M${x(0)},${y(base)}`];
  log.forEach((e, i) => {
    if (i > 0 && e.verdict.keep) {
      step.push(`H${x(e.n)}`, `V${y(e.stats.stintPace)}`);
      best = e.stats.stintPace;
    }
  });
  step.push(`H${x(running ?? log[log.length - 1]!.n)}`);
  const h = hover !== null ? log[hover] : null;

  return (
    <figure className="relative">
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 font-timing text-sm text-smoke">
        <span>Stint pace per experiment (s): faster is higher up</span>
        <span className="flex items-center gap-3">
          <Key swatch={<span className="h-[2px] w-4 bg-red" />} label="Best so far" />
          <Key swatch={<span className="h-2.5 w-2.5 rounded-full bg-green" />} label="Kept" />
          <Key swatch={<span className="h-2.5 w-2.5 rounded-full border-2 border-smoke" />} label="Reverted" />
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Stint pace from ${base.toFixed(2)} s to ${best.toFixed(2)} s over ${log.length - 1} experiments`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--color-graphite)" strokeWidth={1} />
            <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-smoke font-mono text-[11px]">
              {t.toFixed(1)}
            </text>
          </g>
        ))}
        {Array.from({ length: budget + 1 }, (_, n) => (
          <text key={n} x={x(n)} y={H - 10} textAnchor="middle" className="fill-smoke font-mono text-[11px]">
            {n === 0 ? 'Base' : n}
          </text>
        ))}
        <path d={step.join(' ')} fill="none" stroke="var(--color-red)" strokeWidth={2} strokeLinejoin="round" />
        {log.map((e, i) => {
          const cx = x(e.n);
          const cy = y(e.stats.stintPace);
          const kept = i === 0 || e.verdict.keep;
          const off = e.stats.stintPace > hi;
          return (
            <g key={e.n}>
              <line x1={cx} x2={cx} y1={y(e.stats.stintPace - err(e))} y2={y(e.stats.stintPace + err(e))} stroke="var(--color-smoke)" strokeWidth={1.5} strokeLinecap="round" />
              {off ? (
                <path d={`M${cx - 5},${cy - 6} L${cx + 5},${cy - 6} L${cx},${cy + 2} Z`} fill="var(--color-smoke)" />
              ) : (
                <circle
                  cx={cx}
                  cy={cy}
                  r={5}
                  fill={kept ? (i === 0 ? 'var(--color-signal)' : 'var(--color-green)') : 'var(--color-asphalt)'}
                  stroke={kept ? 'var(--color-asphalt)' : 'var(--color-smoke)'}
                  strokeWidth={2}
                />
              )}
              <rect
                x={cx - 14}
                y={PAD.t}
                width={28}
                height={H - PAD.t - PAD.b}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`Experiment ${e.n}: ${e.stats.stintPace.toFixed(2)} s`}
              />
            </g>
          );
        })}
        {running !== null && running <= budget && (
          <circle cx={x(running)} cy={y(best)} r={5} fill="var(--color-red)" className="animate-pulse" />
        )}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute z-10 w-60 -translate-x-1/2 bg-tarmac px-3 py-2 font-timing text-sm text-paper shadow-lg"
          style={{ left: `${(x(h.n) / W) * 100}%`, top: 0 }}
        >
          <div className="font-semibold">
            {h.change
              ? `${SETUP_FIELDS[h.change.field].label} ${formatSetting(h.change.field, h.change.from)} → ${formatSetting(h.change.field, h.change.to)}`
              : 'Base setup'}
          </div>
          <div className="font-mono text-xs tabular-nums text-paper/80">
            {h.stats.stintPace.toFixed(3)} s · noise ±{err(h).toFixed(2)} s
          </div>
          {h.change && (
            <div className="font-mono text-xs tabular-nums text-paper/80">
              {h.verdict.gain >= 0 ? '−' : '+'}
              {Math.abs(h.verdict.gain).toFixed(3)} s vs best · {h.verdict.keep ? 'kept' : `reverted: ${h.verdict.reason}`}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

function Key({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {swatch}
      {label}
    </span>
  );
}

function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(+t.toFixed(6));
  return out;
}
