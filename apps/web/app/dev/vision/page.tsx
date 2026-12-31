import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { VisionBench } from './VisionBench';

export const metadata: Metadata = { title: 'Vision bench (dev) | UNDERCUT', robots: { index: false } };

/** Dev-only: runs the shipped vision models on held-out frames in the browser and times them. */
export default function VisionBenchPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <VisionBench />;
}
