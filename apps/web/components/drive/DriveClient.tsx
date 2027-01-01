'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { TrackId } from '@undercut/data';
import { TRACKS } from '@undercut/data';
import { TIMES_OF_DAY, defaultTimeOfDay, type Quality, type TimeOfDay } from '@undercut/trackside';
import { detectQuality, loadSetting, saveSetting, type QualitySetting } from '@/lib/game/quality';
import { parseLaps } from '@/lib/game/constants';
import { RadioController } from '@/lib/game/radio';
import { DriveSession } from '@/lib/game/session';
import { RadioCard } from './RadioCard';
import { Debrief } from './Debrief';
import { Hud } from './Hud';
import { PitWall } from './PitWall';
import { QualityPicker } from './QualityPicker';
import { SoundToggle } from './SoundToggle';
import { TalkMenu } from './TalkMenu';
import { VisionPanel } from './VisionPanel';

// three.js needs the browser: load the scene on the client only.
const DriveScene = dynamic(() => import('./DriveScene'), { ssr: false });

export function DriveClient({ trackId }: { trackId: TrackId }) {
  const [session, setSession] = useState<DriveSession | null>(null);
  const [radio, setRadio] = useState<RadioController | null>(null);
  const [setting, setSetting] = useState<QualitySetting | null>(null);
  const [detected, setDetected] = useState<Quality | null>(null);
  const [debrief, setDebrief] = useState(false);
  const [pitWall, setPitWall] = useState(false);
  const [time, setTime] = useState<TimeOfDay>(() => defaultTimeOfDay(TRACKS[trackId]));

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('time');
    if (TIMES_OF_DAY.includes(fromUrl as TimeOfDay)) setTime(fromUrl as TimeOfDay);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const s = new DriveSession(trackId, params.get('team') ?? undefined, parseLaps(params.get('laps')));
    s.attach();
    const r = new RadioController(s);
    r.start();
    setSession(s);
    setRadio(r);
    return () => {
      r.stop();
      s.detach();
    };
  }, [trackId]);

  // P opens the pit-wall view (Escape closes it).
  useEffect(() => {
    if (!session) return;
    const off = session.onUiKey((code) => {
      if (code === 'KeyP') setPitWall((v) => !v);
      if (code === 'Escape') setPitWall(false);
    });
    return off;
  }, [session]);

  useEffect(() => {
    setSetting(loadSetting());
    let live = true;
    detectQuality().then((q) => live && setDetected(q));
    return () => {
      live = false;
    };
  }, []);

  const quality: Quality | null = setting === null ? null : setting === 'auto' ? detected : setting;

  const choose = (next: QualitySetting) => {
    saveSetting(next);
    setSetting(next);
  };

  return (
    <main className="fixed inset-0 overflow-hidden bg-carbon" data-quality={quality ?? undefined}>
      {session && quality && (
        <>
          {/* Remount the canvas on a preset change: antialiasing is fixed per WebGL context. */}
          <DriveScene key={quality} session={session} quality={quality} time={time} />
          {!debrief && <Hud session={session} onDebrief={() => setDebrief(true)} />}
          {debrief && <Debrief session={session} onClose={() => setDebrief(false)} />}
          {pitWall && !debrief && <PitWall session={session} radio={radio} onClose={() => setPitWall(false)} />}
          <SoundToggle session={session} radio={radio} />
          {!debrief && <TalkMenu session={session} />}
          {radio && !debrief && <RadioCard radio={radio} teamColour={session.teams[0]!.livery.primary} />}
        </>
      )}
      {setting && <QualityPicker setting={setting} detected={detected} onChange={choose} time={time} onTimeChange={setTime} />}
      <div className={`absolute bottom-5 left-4 flex items-end gap-2 md:left-6 ${debrief ? 'hidden' : ''}`}>
        <Link href="/race" className="bg-asphalt/80 px-3 py-1.5 font-timing text-base text-signal backdrop-blur hover:text-red">
          Back to circuits
        </Link>
        {session && <VisionPanel session={session} />}
      </div>
    </main>
  );
}
