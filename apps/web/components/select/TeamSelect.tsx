'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { HOUSE_RESERVE, PLAYER_TEAM_ID, TEAMS, TRACKS, isTeamId, type TrackId } from '@undercut/data';
import { RACE_LENGTHS, parseLaps, type RaceLength } from '@/lib/game/constants';
import { loadRaceSetup, saveRaceSetup } from '@/lib/garage/saved';

const TeamStage = dynamic(() => import('./TeamStage'), { ssr: false });

const KEY = 'undercut.team';
const LAPS_KEY = 'undercut.laps';

const DISTANCE_NOTE: Record<RaceLength, string> = {
  5: 'Flat out, no stop needed.',
  10: 'A stop is a close call.',
  15: 'Plan at least one stop.',
};

/** Pick the team you drive for: the list on the left, the car on its platform on the right. */
export function TeamSelect({ trackId }: { trackId: TrackId }) {
  const router = useRouter();
  const track = TRACKS[trackId];
  const [index, setIndex] = useState(0);
  const [reduce, setReduce] = useState(false);
  const [laps, setLaps] = useState<RaceLength>(5);
  const [garage, setGarage] = useState(false);
  const team = TEAMS[index]!;
  const href = `/drive/${trackId}?team=${team.id}&laps=${laps}`;
  // A race lap for the AI is about 1.24x the pole lap.
  const minutes = (n: number) => Math.round((n * track.reference.lapTimeS * 1.24) / 60);

  useEffect(() => {
    setReduce(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    try {
      const saved = localStorage.getItem(KEY);
      if (saved && isTeamId(saved)) setIndex(TEAMS.findIndex((t) => t.id === saved));
      setLaps(parseLaps(localStorage.getItem(LAPS_KEY)));
      setGarage(loadRaceSetup(trackId) !== null);
    } catch {
      /* storage blocked */
    }
  }, [trackId]);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, team.id);
      localStorage.setItem(LAPS_KEY, String(laps));
    } catch {
      /* ignore */
    }
    router.prefetch(`/drive/${trackId}`);
  }, [team.id, laps, trackId, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') setIndex((i) => (i + 1) % TEAMS.length);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') setIndex((i) => (i - 1 + TEAMS.length) % TEAMS.length);
      else if (e.key === 'Enter' && !['A', 'BUTTON'].includes((e.target as HTMLElement).tagName)) router.push(href);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [href, router]);

  const seat =
    team.id === PLAYER_TEAM_ID
      ? `The house team. When you drive for someone else, its reserve driver ${HOUSE_RESERVE.first} ${HOUSE_RESERVE.last} races this car.`
      : `You take ${team.driver.first} ${team.driver.last}'s seat for this race. ${HOUSE_RESERVE.first} ${HOUSE_RESERVE.last} drives the house car in your place.`;

  return (
    <div className="grid min-h-0 flex-1 gap-6 px-6 pb-8 md:px-10 lg:grid-cols-[minmax(300px,4fr)_8fr] lg:gap-10">
      <section className="flex flex-col justify-center gap-6" aria-label="Teams">
        <div>
          <h1 className="display text-5xl md:text-7xl">Choose your team</h1>
          <p className="mt-3 font-timing text-base text-smoke">
            {track.name}.{' '}
            <Link href="/race" className="text-signal underline-offset-4 hover:underline">
              Change circuit
            </Link>
          </p>
          <div className="mt-4">
            <div className="flex gap-1" role="radiogroup" aria-label="Race distance">
              {RACE_LENGTHS.map((n) => {
                const on = n === laps;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setLaps(n)}
                    className={`flex flex-col items-start px-4 py-1.5 font-timing transition-colors duration-[var(--dur-wipe)] ${
                      on ? 'bg-red text-paper' : 'bg-asphalt text-signal hover:bg-graphite/60'
                    }`}
                  >
                    <span className="text-lg font-semibold leading-tight">{n} laps</span>
                    <span className={`text-xs ${on ? 'text-paper/75' : 'text-smoke'}`}>about {minutes(n)} min</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 font-timing text-sm text-smoke">{DISTANCE_NOTE[laps]}</p>
            <p className="mt-1 font-timing text-sm text-smoke">
              {garage ? (
                <>
                  Your car runs the setup from the{' '}
                  <Link href="/garage" className="text-signal underline-offset-4 hover:underline">
                    garage
                  </Link>
                  .{' '}
                  <button
                    type="button"
                    className="text-signal underline underline-offset-4 hover:text-red"
                    onClick={() => {
                      saveRaceSetup(trackId, null);
                      setGarage(false);
                    }}
                  >
                    Use the base setup
                  </button>
                </>
              ) : (
                <>
                  Base setup.{' '}
                  <Link href="/garage" className="text-signal underline-offset-4 hover:underline">
                    Tune it in the garage
                  </Link>
                </>
              )}
            </p>
          </div>
        </div>
        <ul className="flex flex-col gap-1" role="listbox" aria-label="Team" aria-activedescendant={`team-${team.id}`}>
          {TEAMS.map((t, i) => {
            const active = i === index;
            return (
              <li key={t.id} id={`team-${t.id}`} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  onDoubleClick={() => router.push(`/drive/${trackId}?team=${t.id}&laps=${laps}`)}
                  className={`flex w-full items-center gap-3 py-2 pl-3 pr-8 text-left transition-colors duration-[var(--dur-wipe)] ${
                    active ? 'speed-cut bg-red text-paper' : 'bg-asphalt text-signal hover:bg-graphite/60'
                  }`}
                >
                  {/* Livery colours are team data, not UI tokens. */}
                  <span className="flex h-7 w-5 flex-col" aria-hidden>
                    <span className="flex-[3]" style={{ background: t.livery.primary }} />
                    <span className="flex-[2]" style={{ background: t.livery.secondary }} />
                  </span>
                  <span className="flex-1 text-lg font-semibold italic leading-tight">{t.name}</span>
                  <span className={`font-timing text-sm ${active ? 'text-paper/75' : 'text-smoke'}`}>{t.short}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="relative flex min-h-[440px] flex-col" aria-label={`${team.name} car`}>
        <div className="relative min-h-[320px] flex-1">
          <TeamStage livery={team.livery} reduce={reduce} />
        </div>
        <div className="flex flex-col gap-5 border-t border-graphite pt-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-[52ch]">
            <div className="flex items-center gap-3">
              <span className="h-8 w-1.5" style={{ background: team.livery.primary }} aria-hidden />
              <h2 key={team.id} className="animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] text-3xl font-bold italic">
                {team.name}
              </h2>
            </div>
            <p className="mt-2 font-timing text-base text-smoke">{seat}</p>
            <p className="mt-1 font-timing text-sm text-smoke">
              Every car has the same performance. Your team sets your colours and the rivals you line up against.
            </p>
          </div>
          <Link
            href={href}
            className="speed-cut inline-flex h-14 shrink-0 items-center self-start bg-red pl-8 pr-12 font-timing text-xl font-semibold text-paper transition-[filter] duration-[var(--dur-wipe)] hover:brightness-110 xl:self-auto"
          >
            Go to the grid
          </Link>
        </div>
      </section>
    </div>
  );
}
