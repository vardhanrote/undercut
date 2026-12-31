'use client';

import { useEffect, useState } from 'react';
import type { DriveSession } from '@/lib/game/session';
import { DRIVER_QUESTIONS, type DriverQuestion } from '@/lib/tactical/triggers';

const LABEL: Record<DriverQuestion, string> = { gap: 'Gaps?', tyres: 'Tyres?', box: 'Box?', pace: 'My driving?' };
const CLOSE_AFTER_MS = 6000;

/**
 * Talk to the crew: T opens four questions, 1 to 4 (or a click) asks one, and the answer comes
 * back over the radio. Speech input can sit on top of this later; the questions stay the same.
 */
export function TalkMenu({ session }: { session: DriveSession }) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<DriverQuestion | null>(null);

  const ask = (q: DriverQuestion) => {
    session.askCrew(q);
    setAsked(q);
    setOpen(false);
  };

  useEffect(
    () =>
      session.onUiKey((code) => {
        if (code === 'KeyT') setOpen((o) => !o);
        else if (code === 'Escape') setOpen(false);
        else if (/^Digit[1-4]$/.test(code))
          setOpen((o) => {
            if (o) ask(DRIVER_QUESTIONS[Number(code.slice(5)) - 1]!);
            return false;
          });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ask only reads the session
    [session],
  );

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), CLOSE_AFTER_MS);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(null), 2500);
    return () => clearTimeout(t);
  }, [asked]);

  return (
    <div className="absolute bottom-14 right-4 flex max-w-[calc(100vw-2rem)] justify-end md:right-6">
      {open ? (
        <ol className="flex gap-1 motion-safe:animate-[toast-in_var(--dur-wipe)_var(--ease-broadcast)]" aria-label="Ask the crew">
          {DRIVER_QUESTIONS.map((q, i) => (
            <li key={q}>
              <button
                type="button"
                onClick={() => ask(q)}
                className="flex items-center gap-2 bg-asphalt/90 px-3 py-1.5 font-timing text-base text-signal backdrop-blur hover:bg-tarmac hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-red"
              >
                <kbd className="tabular bg-red px-1.5 font-mono text-xs text-paper">{i + 1}</kbd>
                {LABEL[q]}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-2 bg-asphalt/80 px-3 py-1.5 font-timing text-base text-signal backdrop-blur hover:bg-graphite focus-visible:outline focus-visible:outline-2 focus-visible:outline-red"
          aria-keyshortcuts="T"
        >
          <kbd className="bg-tarmac px-1.5 font-mono text-xs text-paper">T</kbd>
          {asked ? `Asked: ${LABEL[asked]}` : 'Talk to the crew'}
        </button>
      )}
    </div>
  );
}
