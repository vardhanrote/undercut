import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';
import { LabClient } from '@/components/lab/LabClient';

export const metadata: Metadata = { title: 'Broadcast Lab | UNDERCUT' };

export default function LabPage() {
  return (
    <main className="carbon flex min-h-[100svh] flex-col gap-6">
      <header className="flex items-center justify-between gap-6 px-6 pt-6 md:px-10 md:pt-8">
        <Link href="/" aria-label="UNDERCUT home" className="text-signal transition-colors duration-[var(--dur-wipe)] hover:text-red">
          <Wordmark className="h-6 w-auto md:h-7" />
        </Link>
        <Link href="/race" className="speed-cut bg-asphalt py-1 pl-3 pr-6 font-timing text-base text-signal hover:text-red">
          Race
        </Link>
      </header>
      <div className="px-6 md:px-10">
        <h1 className="display text-5xl md:text-6xl">Broadcast Lab</h1>
        <p className="mt-2 max-w-2xl text-[17px] leading-snug">The race&apos;s computer vision on footage of your choice: it finds and follows every car in a clip, frame by frame.</p>
      </div>
      <LabClient />
    </main>
  );
}
