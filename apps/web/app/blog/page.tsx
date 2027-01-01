import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';
import { parsePost } from '@/lib/blog/markdown';

/** The write-up lives in docs/blog.md (ready to cross-post); this page renders it at build time. */
const post = parsePost(readFileSync(path.join(process.cwd(), '../../docs/blog.md'), 'utf8'));

export const metadata: Metadata = {
  title: `${post.title} | UNDERCUT`,
  description: 'Ten weeks building a browser racing game with a team of AI agents on the pit wall: what worked, what the evals caught, and making it run on a 2015 laptop.',
};

export default function BlogPage() {
  return (
    <main className="carbon min-h-[100svh] pb-20">
      <header className="flex items-center justify-between gap-6 px-6 pt-6 md:px-10 md:pt-8">
        <Link href="/" aria-label="UNDERCUT home" className="text-signal transition-colors duration-[var(--dur-wipe)] hover:text-red">
          <Wordmark className="h-6 w-auto md:h-7" />
        </Link>
        <Link href="/race" className="speed-cut bg-asphalt py-1 pl-3 pr-6 font-timing text-base text-signal hover:text-red">
          Race
        </Link>
      </header>
      <article className="mx-auto mt-10 flex max-w-[68ch] flex-col gap-5 px-6">
        <h1 className="display text-4xl leading-[1.05] md:text-6xl">{post.title}</h1>
        {post.blocks}
        <p className="mt-6 font-timing text-base text-smoke">
          <Link href="/engineering" className="text-signal underline underline-offset-4 hover:text-red">
            See the system running
          </Link>
          {' · '}
          <Link href="/race" className="text-signal underline underline-offset-4 hover:text-red">
            Drive it
          </Link>
        </p>
      </article>
    </main>
  );
}
