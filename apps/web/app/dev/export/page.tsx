import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ExportClient } from './ExportClient';

export const metadata: Metadata = { title: 'Vision exporter (dev) | UNDERCUT', robots: { index: false } };

/** Dev-only tool: renders labelled training frames for the vision models. Not in production. */
export default function ExportPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <ExportClient />;
}
