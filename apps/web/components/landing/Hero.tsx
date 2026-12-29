'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Quality } from '@undercut/trackside';
import { Wordmark } from '@/components/brand/Wordmark';
import { detectQuality, loadSetting } from '@/lib/game/quality';
import type { TickerRow } from './HeroScene';

// The 3D race loads after the page has painted, on the client only.
const HeroScene = dynamic(() => import('./HeroScene'), { ssr: false });

const LIGHT_MS = 650;

/** Full-screen landing hero: a live night race behind the headline, and the Lights out start. */
export function Hero() {
  const router = useRouter();
  const section = useRef<HTMLElement>(null);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [visible, setVisible] = useState(true);
  const [rows, setRows] = useState<TickerRow[]>([]);
  const [lights, setLights] = useState<number | 'out' | null>(null);

  useEffect(() => {
    const setting = loadSetting();
    if (setting !== 'auto') setQuality(setting);
    else detectQuality().then(setQuality);
    router.prefetch('/race');
  }, [router]);

  // Stop rendering the race once the hero scrolls out of view.
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const onTicker = useCallback((r: TickerRow[]) => setRows(r), []);

  const lightsOut = () => {
    if (lights !== null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      router.push('/race');
      return;
    }
    setLights(0);
    for (let i = 1; i <= 5; i++) setTimeout(() => setLights(i), i * LIGHT_MS);
    // A random hold after the fifth light, as on a real grid.
    const out = 5 * LIGHT_MS + 500 + Math.random() * 700;
    setTimeout(() => setLights('out'), out);
    setTimeout(() => router.push('/race'), out + 650);
  };

  return (
    <section ref={section} className="relative h-[100svh] min-h-[600px] overflow-hidden bg-carbon" aria-label="UNDERCUT">
      <div className={`absolute inset-0 transition-opacity duration-1000 ${rows.length ? 'opacity-100' : 'opacity-0'}`}>
        {quality && <HeroScene quality={quality} paused={!visible} onTicker={onTicker} />}
      </div>
      {/* Scrim so the headline reads over any shot. */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, color-mix(in srgb, var(--color-carbon) 88%, transparent) 0%, color-mix(in srgb, var(--color-carbon) 40%, transparent) 45%, transparent 70%), linear-gradient(0deg, var(--color-carbon) 0%, transparent 30%)',
        }}
      />

      <div className="relative flex h-full flex-col justify-end gap-8 px-6 pb-28 md:px-12 md:pb-32">
        <div className="max-w-[640px]">
          <Wordmark className="w-full max-w-[560px] animate-[hero-wipe_900ms_var(--ease-broadcast)_both] text-signal" />
          <p className="mt-3 animate-[hero-rise_700ms_var(--ease-broadcast)_250ms_both] font-timing text-xl tracking-wide text-smoke">
            Autonomous Race Intelligence
          </p>
          <p className="mt-6 max-w-[36ch] animate-[hero-rise_700ms_var(--ease-broadcast)_400ms_both] text-2xl font-light leading-snug md:text-[1.7rem]">
            Race real Formula 1 circuits in your browser against seven AI drivers. Next up: an AI pit wall that calls
            your strategy over the radio.
          </p>
          <div className="mt-8 flex animate-[hero-rise_700ms_var(--ease-broadcast)_550ms_both] flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={lightsOut}
              className="speed-cut inline-flex h-16 items-center gap-4 bg-red pl-8 pr-12 font-timing text-2xl font-semibold text-signal transition-[filter] duration-[var(--dur-wipe)] hover:brightness-110"
            >
              <span className="flex gap-1" aria-hidden>
                {Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className="h-2.5 w-2.5 rounded-full bg-carbon/50" />
                ))}
              </span>
              Lights out
            </button>
            <Link href="/drive/monza" className="font-timing text-lg text-smoke underline-offset-4 hover:text-signal hover:underline">
              Skip to Monza
            </Link>
          </div>
        </div>
      </div>

      <LiveChip live={rows.length > 0} />
      <TickerBand rows={rows} />
      {lights !== null && <StartSequence lit={lights} />}
    </section>
  );
}

function LiveChip({ live }: { live: boolean }) {
  return (
    <div className="absolute right-4 top-4 flex items-center gap-2 bg-carbon/70 px-3 py-1.5 font-timing text-sm text-signal backdrop-blur md:right-8 md:top-6">
      <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-red' : 'bg-graphite'}`} aria-hidden />
      {live ? 'Live simulation: eight AI drivers, Bahrain at night' : 'Loading the race'}
    </div>
  );
}

/** Live timing from the background race, scrolling along the bottom edge. */
function TickerBand({ rows }: { rows: TickerRow[] }) {
  if (!rows.length) return <div className="absolute inset-x-0 bottom-0 h-11 border-t border-graphite bg-carbon/85" />;
  const items = rows.map((r) => (
    <span key={r.code} className="flex items-center gap-2 pr-10">
      <span className="tabular text-smoke">{r.position}</span>
      <span className="h-3.5 w-1" style={{ background: r.colour }} />
      <span className="font-semibold text-signal">{r.code}</span>
      <span className="tabular text-signal">{Math.round(r.speedKph)} km/h</span>
      <span className="tabular text-smoke">{r.interval === null ? 'Leader' : `+${r.interval.toFixed(3)}`}</span>
    </span>
  ));
  return (
    <div className="absolute inset-x-0 bottom-0 flex h-11 items-center overflow-hidden border-t border-graphite bg-carbon/85 font-timing text-base backdrop-blur" aria-hidden>
      <div className="flex shrink-0 animate-[ticker_38s_linear_infinite] whitespace-nowrap">
        <span className="flex">{items}</span>
        <span className="flex">{items}</span>
      </div>
    </div>
  );
}

/** The five red lights, one at a time, then out: the button's way into circuit select. */
function StartSequence({ lit }: { lit: number | 'out' }) {
  const n = lit === 'out' ? 0 : lit;
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-carbon/80 backdrop-blur-sm" role="status" aria-live="assertive">
      <div className="flex gap-3 rounded-sm bg-carbon p-5 md:gap-4 md:p-6">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-3">
            {[0, 1].map((r) => (
              <span
                key={r}
                className="h-12 w-12 rounded-full transition-[background,box-shadow] duration-75 md:h-16 md:w-16"
                style={
                  i < n ? { background: 'var(--color-red)', boxShadow: '0 0 32px var(--color-red)' } : { background: 'var(--color-asphalt)' }
                }
              />
            ))}
          </div>
        ))}
      </div>
      <p className={`text-4xl font-bold italic ${lit === 'out' ? 'animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] text-signal' : 'text-transparent'}`}>
        Lights out
      </p>
    </div>
  );
}
