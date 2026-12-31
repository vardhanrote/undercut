'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { sessionId } from '@/lib/game/radio';
import type { DriveSession } from '@/lib/game/session';
import { DRIVER_QUESTIONS, type DriverQuestion } from '@/lib/tactical/triggers';
import { PushToTalk, type VoiceResult } from '@/lib/voice/pushToTalk';

const LABEL: Record<DriverQuestion, string> = { gap: 'Gaps?', tyres: 'Tyres?', box: 'Box?', pace: 'My driving?' };
const CLOSE_AFTER_MS = 6000;
/** Holding T longer than this talks; a shorter tap opens the menu. */
const HOLD_MS = 250;

const ERROR_TEXT: Record<Exclude<VoiceResult, { text: string }>['error'], string> = {
  'no-mic': 'No microphone: use 1 to 4',
  'no-keys': 'Voice needs the AI crew: use 1 to 4',
  quota: 'Voice quota used up: use 1 to 4',
  failed: 'Radio problem: use 1 to 4',
  'too-short': 'Hold T while you speak',
};

type Status = { kind: 'idle' } | { kind: 'listening' } | { kind: 'thinking' } | { kind: 'note'; text: string };

/**
 * Talk to the crew. Hold T (or the button) and speak: Groq Whisper transcribes it and the words
 * become one of four questions. Tap T for the menu instead and press 1 to 4. Either way the answer
 * comes back over the radio.
 */
export function TalkMenu({ session }: { session: DriveSession }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const ptt = useMemo(() => (PushToTalk.supported() ? new PushToTalk() : null), []);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const talking = useRef(false);

  const note = (text: string) => setStatus({ kind: 'note', text });
  const ask = (q: DriverQuestion, heard?: string) => {
    session.askCrew(q);
    setOpen(false);
    note(heard ? `Heard: “${heard}”` : `Asked: ${LABEL[q]}`);
  };

  // Press: start a hold timer. Held past HOLD_MS: record. Release: send, or open the menu on a tap.
  const press = () => {
    if (holdTimer.current || talking.current) return;
    holdTimer.current = setTimeout(async () => {
      holdTimer.current = null;
      if (!ptt) return;
      talking.current = true;
      setOpen(false);
      setStatus({ kind: 'listening' });
      if (!(await ptt.start(() => void releaseRef.current()))) {
        talking.current = false;
        note(ERROR_TEXT['no-mic']);
      }
    }, HOLD_MS);
  };
  const release = async () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
      setOpen((o) => !o);
      return;
    }
    if (!talking.current || !ptt?.recording) return;
    talking.current = false;
    setStatus({ kind: 'thinking' });
    const r = await ptt.stop(sessionId());
    if ('error' in r) note(ERROR_TEXT[r.error]);
    else if (r.q) ask(r.q, r.text);
    else note(r.text ? `Didn't catch that: “${r.text}”` : "Didn't catch that");
  };
  const pressRef = useRef(press);
  const releaseRef = useRef(release);
  useEffect(() => {
    pressRef.current = press;
    releaseRef.current = release;
  });

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'KeyT' || e.repeat) return;
      pressRef.current();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'KeyT') void releaseRef.current();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const off = session.onUiKey((code) => {
      if (code === 'Escape') setOpen(false);
      else if (/^Digit[1-4]$/.test(code))
        setOpen((o) => {
          if (o) {
            const q = DRIVER_QUESTIONS[Number(code.slice(5)) - 1]!;
            session.askCrew(q);
            setStatus({ kind: 'note', text: `Asked: ${LABEL[q]}` });
          }
          return false;
        });
    });
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      off();
    };
  }, [session, ptt]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), CLOSE_AFTER_MS);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (status.kind !== 'note') return;
    const t = setTimeout(() => setStatus({ kind: 'idle' }), 3500);
    return () => clearTimeout(t);
  }, [status]);

  const live = status.kind === 'listening' || status.kind === 'thinking';
  return (
    <div className="absolute bottom-14 right-4 flex max-w-[calc(100vw-2rem)] justify-end md:right-6">
      {open && !live ? (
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
          onPointerDown={press}
          onPointerUp={() => void release()}
          onPointerLeave={() => talking.current && void release()}
          className={`flex select-none items-center gap-2 px-3 py-1.5 font-timing text-base backdrop-blur focus-visible:outline focus-visible:outline-2 focus-visible:outline-red ${
            live ? 'bg-red text-paper' : 'bg-asphalt/80 text-signal hover:bg-graphite'
          }`}
          aria-keyshortcuts="T"
          aria-live="polite"
          title={ptt ? 'Hold T and speak, or tap T for questions. Speech is sent to Groq to be transcribed and is not stored.' : 'Tap T for questions'}
        >
          <kbd className={`px-1.5 font-mono text-xs ${live ? 'bg-paper text-red' : 'bg-tarmac text-paper'}`}>T</kbd>
          {status.kind === 'listening' ? (
            <>
              <span className="h-2 w-2 rounded-full bg-paper motion-safe:animate-pulse" aria-hidden />
              Listening
            </>
          ) : status.kind === 'thinking' ? (
            'Radio check…'
          ) : status.kind === 'note' ? (
            <span className="max-w-[300px] truncate">{status.text}</span>
          ) : ptt ? (
            'Hold to talk, tap for questions'
          ) : (
            'Talk to the crew'
          )}
        </button>
      )}
    </div>
  );
}
