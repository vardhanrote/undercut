import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { TRACKS, TRACK_IDS, type TrackId } from '@undercut/data';
import { SelectHeader } from '@/components/select/SelectHeader';
import { TeamSelect } from '@/components/select/TeamSelect';

export function generateStaticParams() {
  return TRACK_IDS.map((track) => ({ track }));
}

export async function generateMetadata({ params }: PageProps<'/race/[track]'>): Promise<Metadata> {
  const { track } = await params;
  const t = TRACKS[track as TrackId];
  return { title: t ? `Choose your team: ${t.name} | UNDERCUT` : 'UNDERCUT' };
}

async function Teams({ params }: { params: PageProps<'/race/[track]'>['params'] }) {
  const { track } = await params;
  if (!(track in TRACKS)) notFound();
  return <TeamSelect trackId={track as TrackId} />;
}

export default function TeamPage({ params }: PageProps<'/race/[track]'>) {
  return (
    <main className="carbon flex min-h-[100svh] flex-col gap-6">
      <SelectHeader step={1} />
      <Suspense fallback={<div className="flex-1" />}>
        <Teams params={params} />
      </Suspense>
    </main>
  );
}
