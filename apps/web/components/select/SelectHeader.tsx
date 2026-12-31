import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';

const STEPS = ['Circuit', 'Team', 'Race'] as const;

/** Top bar for the pre-race flow: the wordmark home link and where you are in the three steps. */
export function SelectHeader({ step }: { step: 0 | 1 }) {
  return (
    <header className="flex items-center justify-between gap-6 px-6 pt-6 md:px-10 md:pt-8">
      <Link
        href="/"
        aria-label="UNDERCUT home"
        className="text-signal transition-colors duration-[var(--dur-wipe)] hover:text-red"
      >
        <Wordmark className="h-6 w-auto md:h-7" />
      </Link>
      <div className="flex items-center gap-4">
        <Link
          href="/garage"
          className="font-timing text-sm text-signal underline-offset-4 hover:text-red hover:underline md:text-base"
        >
          Garage
        </Link>
        <Link
          href="/lab"
          className="font-timing text-sm text-signal underline-offset-4 hover:text-red hover:underline md:text-base"
        >
          Broadcast Lab
        </Link>
        <Link
          href="/engineering"
          className="font-timing text-sm text-signal underline-offset-4 hover:text-red hover:underline md:text-base"
        >
          Engineering
        </Link>
        <ol className="flex items-center gap-1 font-timing text-sm md:text-base" aria-label="Steps">
          {STEPS.map((label, i) => (
            <li
              key={label}
              aria-current={i === step ? 'step' : undefined}
              className={`speed-cut py-1 pl-3 pr-6 ${
                i === step
                  ? 'bg-red text-paper'
                  : i < step
                    ? 'bg-tarmac text-paper'
                    : 'bg-asphalt text-smoke'
              }`}
            >
              <span className="tabular mr-1.5 text-xs opacity-70">{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </div>
    </header>
  );
}
