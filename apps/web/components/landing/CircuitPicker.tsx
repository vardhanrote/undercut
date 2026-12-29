import Link from 'next/link';
import { TRACKS, TRACK_IDS } from '@undercut/data';
import { formatLapTime, mapGeometry } from '@/lib/track-geometry';

const SHORT: Record<string, string> = { monza: 'Monza', bahrain: 'Bahrain' };

export function CircuitPicker() {
  return (
    <ul className="divide-y divide-graphite border-y border-graphite">
      {TRACK_IDS.map((id) => {
        const t = TRACKS[id];
        const geo = mapGeometry(t, 400, 24, 4);
        const stats: [string, string][] = [
          ['Length', `${(t.lengthM / 1000).toFixed(3)} km`],
          ['Corners', String(t.corners.length)],
          ['DRS zones', String(t.drsZones.length)],
          ['Elevation change', `${t.elevationRangeM.toFixed(0)} m`],
          ['2025 pole lap', formatLapTime(t.reference.lapTimeS)],
        ];
        return (
          <li key={id} className="group grid items-center gap-6 py-8 md:grid-cols-[180px_1fr_auto] md:gap-10">
            <svg viewBox={geo.viewBox} className="h-36 w-44" aria-hidden>
              <path
                d={geo.path}
                fill="none"
                stroke="var(--color-graphite)"
                strokeWidth={10}
                strokeLinejoin="round"
                className="transition-[stroke] duration-[var(--dur-wipe)] group-hover:stroke-[var(--color-red)]"
              />
            </svg>
            <div>
              <h3 className="text-3xl font-bold italic leading-tight">{t.name}</h3>
              <p className="font-timing text-lg text-smoke">
                {t.country}, {t.timeOfDay === 'night' ? 'night race under floodlights' : 'daytime'}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-5">
                {stats.map(([k, v]) => (
                  <div key={k}>
                    <dt className="font-timing text-sm text-smoke">{k}</dt>
                    <dd className="tabular text-base">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <Link
              href={`/race/${id}`}
              className="speed-cut inline-flex h-12 items-center bg-signal px-7 font-timing text-lg font-semibold text-carbon transition-colors duration-[var(--dur-wipe)] hover:bg-red hover:text-signal"
            >
              Race at {SHORT[id] ?? t.name}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
