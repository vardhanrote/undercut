'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { TrackId } from '@undercut/data';
import { DriveSession } from '@/lib/game/session';
import { Hud } from './Hud';

// three.js needs the browser: load the scene on the client only.
const DriveScene = dynamic(() => import('./DriveScene'), { ssr: false });

export function DriveClient({ trackId }: { trackId: TrackId }) {
  const [session, setSession] = useState<DriveSession | null>(null);

  useEffect(() => {
    const s = new DriveSession(trackId);
    s.attach();
    setSession(s);
    return () => s.detach();
  }, [trackId]);

  return (
    <main className="fixed inset-0 overflow-hidden bg-carbon">
      {session && (
        <>
          <DriveScene session={session} />
          <Hud session={session} />
        </>
      )}
      <Link
        href="/"
        className="absolute bottom-5 left-4 font-timing text-base text-smoke hover:text-signal md:left-6"
      >
        Back to circuits
      </Link>
    </main>
  );
}
