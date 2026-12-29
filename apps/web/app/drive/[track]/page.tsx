import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { TRACKS, TRACK_IDS, type TrackId } from '@undercut/data';
import { DriveClient } from '@/components/drive/DriveClient';

export function generateStaticParams() {
  return TRACK_IDS.map((track) => ({ track }));
}

export async function generateMetadata({ params }: PageProps<'/drive/[track]'>): Promise<Metadata> {
  const { track } = await params;
  const t = TRACKS[track as TrackId];
  return { title: t ? `Drive ${t.name} | UNDERCUT` : 'UNDERCUT' };
}

async function Drive({ params }: { params: PageProps<'/drive/[track]'>['params'] }) {
  const { track } = await params;
  if (!(track in TRACKS)) notFound();
  return <DriveClient trackId={track as TrackId} />;
}

export default function DrivePage({ params }: PageProps<'/drive/[track]'>) {
  // Reading params inside Suspense keeps the route shell instant (Next.js 16 cache components).
  return (
    <Suspense fallback={<main className="fixed inset-0 bg-carbon" />}>
      <Drive params={params} />
    </Suspense>
  );
}
