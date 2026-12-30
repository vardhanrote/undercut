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
    <section ref={section} className="relative h-[100svh] min-h-[640px] overflow-hidden bg-tarmac" aria-label="UNDERCUT">
      <div className={`absolute inset-0 transition-opacity duration-1000 lg:left-[30%] ${rows.length ? 'opacity-100' : 'opacity-0'}`}>
        {quality && <HeroScene quality={quality} paused={!visible} onTicker={onTicker} />}
      </div>

      {/* The pit-wall panel: white, cut at 12 degrees where it meets the live race. */}
      <div className="hero-panel absolute inset-x-0 bottom-11 flex flex-col justify-end bg-asphalt px-6 pb-10 pt-10 text-signal lg:inset-y-0 lg:bottom-11 lg:right-auto lg:w-[52%] lg:justify-center lg:pb-16 lg:pl-12 lg:pr-28">
        <div className="max-w-[600px]">
          <Wordmark className="w-full max-w-[540px] animate-[hero-wipe_900ms_var(--ease-broadcast)_both] text-signal" />
          <p className="speed-cut mt-4 inline-block animate-[hero-wipe_700ms_var(--ease-broadcast)_200ms_both] bg-red py-1.5 pl-4 pr-10 font-timing text-xl font-semibold text-paper md:text-2xl">
            Autonomous Race Intelligence
          </p>
          <p className="mt-6 max-w-[34ch] animate-[hero-rise_700ms_var(--ease-broadcast)_400ms_both] text-xl leading-snug md:text-2xl">
            Race real Formula 1 circuits in your browser against seven rivals, while an AI pit crew reads the race and
            calls your strategy over team radio.
          </p>
          <div className="mt-8 flex animate-[hero-rise_700ms_var(--ease-broadcast)_550ms_both] flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={lightsOut}
              className="speed-cut inline-flex h-16 items-center gap-4 bg-red pl-8 pr-12 font-timing text-2xl font-semibold text-paper transition-[background-color] duration-[var(--dur-wipe)] hover:bg-red-deep"
            >
              <span className="flex gap-1 rounded-sm bg-tarmac px-1.5 py-1" aria-hidden>
                {Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className="h-2.5 w-2.5 rounded-full bg-tarmac-lift" />
                ))}
              </span>
              Lights out
            </button>
            <Link href="/drive/monza" className="font-timing text-lg text-smoke underline-offset-4 hover:text-red hover:underline">
              Skip to Monza
            </Link>
          </div>
        </div>
        <div className="kerb absolute inset-x-0 bottom-0 lg:hidden" aria-hidden />
      </div>

      <LiveChip live={rows.length > 0} />
      <TickerBand rows={rows} />
      {lights !== null && <StartSequence lit={lights} />}
    </section>
  );
}

function LiveChip({ live }: { live: boolean }) {
  return (
    <div className="absolute right-4 top-4 flex items-center gap-2 bg-asphalt px-3 py-1.5 font-timing text-sm text-signal shadow-md md:right-8 md:top-6">
      <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-red' : 'bg-graphite'}`} aria-hidden />
      {live ? 'Live simulation: eight AI drivers, Bahrain at night' : 'Loading the race'}
    </div>
  );
}

/** Live timing from the background race, scrolling along the bottom edge. */
function TickerBand({ rows }: { rows: TickerRow[] }) {
  if (!rows.length) return <div className="absolute inset-x-0 bottom-0 h-11 bg-asphalt"><div className="kerb" /></div>;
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
    <div className="absolute inset-x-0 bottom-0 flex h-11 items-center overflow-hidden bg-asphalt font-timing text-base text-signal" aria-hidden>
      <div className="kerb absolute inset-x-0 top-0" />
      <span className="speed-cut relative z-10 flex h-full shrink-0 items-center bg-red pl-4 pr-8 pt-1.5 font-semibold text-paper">Live timing</span>
      <div className="flex shrink-0 animate-[ticker_38s_linear_infinite] whitespace-nowrap pt-1.5">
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
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-asphalt/85 backdrop-blur-sm" role="status" aria-live="assertive">
      <div className="flex gap-3 rounded-sm bg-tarmac p-5 shadow-2xl md:gap-4 md:p-6">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-3">
            {[0, 1].map((r) => (
              <span
                key={r}
                className="h-12 w-12 rounded-full transition-[background,box-shadow] duration-75 md:h-16 md:w-16"
                style={
                  i < n ? { background: 'var(--color-red)', boxShadow: '0 0 32px var(--color-red)' } : { background: 'var(--color-tarmac-lift)' }
                }
              />
            ))}
          </div>
        ))}
      </div>
      <p className={`display speed-cut bg-red py-2 pl-6 pr-12 text-5xl ${lit === 'out' ? 'animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] text-paper' : 'invisible'}`}>
        Lights out
      </p>
    </div>
  );
}
