'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TRACKS, TRACK_IDS, type TrackId } from '@undercut/data';
import { RACE_LAPS } from '@/lib/game/constants';
import { formatLapTime } from '@/lib/track-geometry';
import { CountUp } from './CountUp';
import { stageModel } from './stageModel';

const CircuitStage = dynamic(() => import('./CircuitStage'), { ssr: false });

/** Pick a circuit: a list on the left, the circuit drawing itself in 3D on the right. */
export function CircuitSelect({ initial }: { initial?: TrackId }) {
  const router = useRouter();
  const [index, setIndex] = useState(() => Math.max(0, TRACK_IDS.indexOf(initial ?? TRACK_IDS[0]!)));
  const [reduce, setReduce] = useState(false);
  const id = TRACK_IDS[index]!;
  const t = TRACKS[id];
  const stretch = stageModel(t).exaggeration;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduce(mq.matches);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') setIndex((i) => (i + 1) % TRACK_IDS.length);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') setIndex((i) => (i - 1 + TRACK_IDS.length) % TRACK_IDS.length);
      else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'A' && (e.target as HTMLElement).tagName !== 'BUTTON') {
        router.push(`/race/${TRACK_IDS[index]}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, router]);

  useEffect(() => {
    router.prefetch(`/race/${id}`);
  }, [id, router]);

  const stats: { label: string; value: number; format: (v: number) => string }[] = [
    { label: 'Lap length', value: t.lengthM / 1000, format: (v) => `${v.toFixed(3)} km` },
    { label: 'Corners', value: t.corners.length, format: (v) => String(Math.round(v)) },
    { label: 'DRS zones', value: t.drsZones.length, format: (v) => String(Math.round(v)) },
    { label: 'Elevation change', value: t.elevationRangeM, format: (v) => `${v.toFixed(0)} m` },
    { label: '2025 pole lap', value: t.reference.lapTimeS, format: (v) => formatLapTime(v) },
    { label: 'Race', value: RACE_LAPS, format: (v) => `${Math.round(v)} laps` },
  ];

  return (
    <div className="grid min-h-0 flex-1 gap-6 px-6 pb-8 md:px-10 lg:grid-cols-[minmax(280px,4fr)_8fr] lg:gap-10">
      <section className="flex flex-col justify-center gap-8" aria-label="Circuits">
        <h1 className="text-4xl font-bold italic leading-none md:text-5xl">Choose a circuit</h1>
        <ul className="flex flex-col gap-2" role="listbox" aria-label="Circuit" aria-activedescendant={`circuit-${id}`}>
          {TRACK_IDS.map((tid, i) => {
            const c = TRACKS[tid];
            const active = i === index;
            return (
              <li key={tid} id={`circuit-${tid}`} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  onDoubleClick={() => router.push(`/race/${tid}`)}
                  className={`group flex w-full items-center gap-4 py-3 pl-4 pr-8 text-left transition-colors duration-[var(--dur-wipe)] ${
                    active ? 'speed-cut bg-signal text-carbon' : 'bg-asphalt/60 text-signal hover:bg-graphite'
                  }`}
                >
                  <span className={`h-10 w-1.5 ${active ? 'bg-red' : 'bg-graphite group-hover:bg-red'}`} />
                  <span className="flex-1">
                    <span className="block text-2xl font-bold italic leading-tight">{c.name.replace('Autodromo Nazionale ', '')}</span>
                    <span className={`block font-timing text-base ${active ? 'text-carbon/70' : 'text-smoke'}`}>
                      {c.country}, {c.timeOfDay === 'night' ? 'night race under floodlights' : 'daytime race'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="font-timing text-sm text-smoke">More circuits are being rebuilt from real track data.</p>
      </section>

      <section className="relative flex min-h-[440px] flex-col" aria-label={`${t.name} details`}>
        <div className="relative min-h-[320px] flex-1">
          <CircuitStage track={t} reduce={reduce} />
          <p className="pointer-events-none absolute right-2 top-2 font-timing text-sm text-smoke">
            Real layout. Height stretched {Math.round(stretch)}× so the elevation shows.
          </p>
        </div>
        <div className="flex flex-col gap-6 border-t border-graphite pt-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h2 className="text-2xl font-semibold italic">{t.name}</h2>
            <dl key={id} className="mt-3 grid grid-cols-3 gap-x-6 gap-y-3 sm:grid-cols-6">
              {stats.map((s) => (
                <div key={s.label}>
                  <dt className="font-timing text-sm text-smoke">{s.label}</dt>
                  <dd>
                    <CountUp value={s.value} format={s.format} className="tabular whitespace-nowrap text-lg" />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <Link
            href={`/race/${id}`}
            className="speed-cut inline-flex h-14 shrink-0 items-center self-start bg-red pl-8 pr-12 font-timing text-xl font-semibold text-signal transition-[filter] duration-[var(--dur-wipe)] hover:brightness-110 xl:self-auto"
          >
            Choose your team
          </Link>
        </div>
      </section>
    </div>
  );
}
