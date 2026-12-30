'use client';

import { useEffect, useRef, useState } from 'react';
import { speedOf } from '@undercut/sim';
import { RaceAudio, loadSoundOn, saveSoundOn } from '@/lib/game/audio';
import type { RadioController } from '@/lib/game/radio';
import type { DriveSession } from '@/lib/game/session';

/**
 * Sound on/off (button or M). Off by default: browsers block audio until the visitor acts,
 * so even a saved "on" waits for the first key press or click before it starts.
 */
export function SoundToggle({ session, radio }: { session: DriveSession; radio?: RadioController | null }) {
  const audio = useRef<RaceAudio | null>(null);
  const [on, setOn] = useState(false);

  // The engineer's voice follows the sound toggle; subtitles always show.
  useEffect(() => {
    radio?.setAudio(audio.current, on);
  }, [radio, on]);

  useEffect(() => {
    const a = new RaceAudio();
    audio.current = a;
    const wanted = loadSoundOn();
    const unlock = () => {
      if (wanted && !a.enabled) void a.setEnabled(true).then(() => setOn(true));
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('pointerdown', unlock);
    };
    if (wanted) {
      window.addEventListener('keydown', unlock);
      window.addEventListener('pointerdown', unlock);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || e.repeat) return;
      const next = !a.enabled;
      saveSoundOn(next);
      void a.setEnabled(next).then(() => setOn(next));
    };
    window.addEventListener('keydown', onKey);

    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!a.enabled) return;
      const car = session.car;
      const st = car.state;
      let rivalDistance = Infinity;
      let rivalRpm = 0;
      for (const c of session.race.cars) {
        if (c.id === 0) continue;
        const d = Math.hypot(c.state.x - st.x, c.state.y - st.y);
        if (d < rivalDistance) {
          rivalDistance = d;
          rivalRpm = c.state.rpm;
        }
      }
      const snap = session.getSnapshot();
      a.update({
        rpm: st.rpm,
        throttle: st.throttle,
        gear: st.gear,
        slide: Math.max(st.gripUseFront, st.gripUseRear),
        lockup: st.brake > 0.5 ? Math.max(0, st.gripUseFront - 0.97) * 6 : 0,
        rivalRpm,
        rivalDistance,
        lightsOn: snap.lightsOn,
        speed: speedOf(st),
      });
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('pointerdown', unlock);
      a.dispose();
    };
  }, [session]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    const next = !a.enabled;
    saveSoundOn(next);
    void a.setEnabled(next).then(() => setOn(next));
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className="absolute bottom-5 right-4 flex items-center gap-2 bg-asphalt/80 px-3 py-1.5 font-timing text-base text-signal backdrop-blur transition-colors duration-[var(--dur-wipe)] hover:bg-graphite focus-visible:outline focus-visible:outline-2 focus-visible:outline-red md:right-6"
    >
      <SpeakerIcon on={on} />
      {on ? 'Sound on' : 'Sound off'}
      <kbd className="ml-1 border border-graphite px-1 text-xs text-smoke">M</kbd>
    </button>
  );
}

function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.8}>
      <path d="M3 8h3l4-3.5v11L6 12H3z" fill="currentColor" stroke="none" />
      {on ? (
        <>
          <path d="M13 7.5a3.5 3.5 0 0 1 0 5" strokeLinecap="round" />
          <path d="M15.5 5a7 7 0 0 1 0 10" strokeLinecap="round" />
        </>
      ) : (
        <path d="M13.5 7.5l4 5M17.5 7.5l-4 5" strokeLinecap="round" />
      )}
    </svg>
  );
}
