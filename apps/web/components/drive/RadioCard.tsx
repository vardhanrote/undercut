'use client';

import { useSyncExternalStore } from 'react';
import type { RadioController, RadioSnapshot } from '@/lib/game/radio';

const AGENT = {
  engineer: { name: 'Engineer', colour: 'var(--color-signal)' },
  strategist: { name: 'Strategist', colour: 'var(--color-purple)' },
  tyreEnergy: { name: 'Tyres & energy', colour: 'var(--color-wet)' },
  rivalAnalyst: { name: 'Rival analyst', colour: 'var(--color-harvest)' },
  drivingCoach: { name: 'Driving coach', colour: 'var(--color-green)' },
} as const;

const TYRE = { soft: 'softs', medium: 'mediums', hard: 'hards' } as const;

const BASIC_REASON: Record<NonNullable<RadioSnapshot['reason']>, string> = {
  'no-keys': 'Basic engineer: the AI crew is not set up on this server.',
  session: 'Basic engineer: you have used this session’s AI radio. It refills in 30 minutes.',
  daily: 'Basic engineer: today’s free AI radio is used up.',
};

/** 14 bars; heights and speeds vary per bar so the wave never looks like a loop. */
function Waveform({ live, colour }: { live: boolean; colour: string }) {
  return (
    <div className="flex h-6 items-center gap-[3px]" aria-hidden>
      {Array.from({ length: 14 }, (_, i) => (
        <span
          key={i}
          className="radio-bar w-[3px] origin-center rounded-full"
          style={{
            height: `${40 + ((i * 37) % 60)}%`,
            background: live ? colour : 'var(--color-graphite)',
            animation: live ? `radio-bar ${0.32 + ((i * 53) % 40) / 100}s ease-in-out ${(i % 5) * -0.07}s infinite` : 'none',
            transform: live ? undefined : 'scaleY(0.25)',
          }}
        />
      ))}
    </div>
  );
}

/**
 * Team radio: who is talking, the waveform, subtitles typed in step with the voice, and the
 * crew's latest thinking underneath.
 */
export function RadioCard({ radio, teamColour }: { radio: RadioController; teamColour: string }) {
  const r = useSyncExternalStore(radio.subscribe, radio.getSnapshot, radio.getSnapshot);
  const m = r.current;
  const thought = r.thoughts[0];
  if (!m && !r.thinking && r.mode !== 'basic' && !r.boxCall) return null;
  return (
    <section
      className="pointer-events-none absolute bottom-[104px] right-4 w-[340px] max-w-[calc(100vw-2rem)] text-signal md:right-6"
      aria-label="Team radio"
      aria-live="polite"
    >
      {m && (
        <div className="animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)] bg-asphalt/90 backdrop-blur">
          <header className="flex items-center gap-3 py-1.5 pl-0 pr-3">
            {/* Team colour is team data, not a UI token. */}
            <span className="h-7 w-1.5" style={{ background: teamColour }} />
            <span className="flex-1 font-timing text-sm font-semibold">Race engineer</span>
            <Waveform live={r.speaking} colour={teamColour} />
          </header>
          <p className={`px-4 pb-3 text-lg font-semibold italic leading-snug ${m.priority === 'urgent' ? 'text-signal' : ''}`}>
            <span>{m.text.slice(0, m.shownChars)}</span>
            <span className="text-smoke/40">{m.text.slice(m.shownChars)}</span>
          </p>
          <footer className="flex items-center justify-between border-t border-graphite px-4 py-1 font-timing text-xs text-smoke">
            <span>{m.source === 'agent' ? 'AI pit crew' : 'Basic engineer'}</span>
            {!r.voice && <span>M for voice</span>}
          </footer>
        </div>
      )}
      {r.boxCall && (
        <div className="speed-cut mt-px flex items-center gap-2 bg-red text-paper py-1.5 pl-4 pr-8 font-timing text-sm font-semibold">
          Press B to box for {TYRE[r.boxCall]}
        </div>
      )}
      {(thought || r.thinking > 0) && (
        <div className="mt-px flex items-start gap-2 bg-asphalt/80 px-4 py-1.5 font-timing text-xs backdrop-blur">
          {r.thinking > 0 && !thought ? (
            <span className="text-smoke">Pit wall is talking it over…</span>
          ) : thought ? (
            <>
              <span className="shrink-0 font-semibold" style={{ color: AGENT[thought.agent].colour }}>
                {AGENT[thought.agent].name}
              </span>
              <span className="line-clamp-2 text-smoke">{thought.text}</span>
            </>
          ) : null}
        </div>
      )}
      {r.mode === 'basic' && r.reason && <div className="mt-px bg-yellow px-4 py-1.5 font-timing text-xs text-tarmac">{BASIC_REASON[r.reason]}</div>}
    </section>
  );
}
