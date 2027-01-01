import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RenderClient } from './RenderClient';

export const metadata: Metadata = { title: 'Cinematic renderer (dev) | UNDERCUT', robots: { index: false } };

/** Dev-only tool: renders the showcase film frame by frame. Not in production. */
export default function RenderPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <RenderClient />;
}
