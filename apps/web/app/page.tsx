import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';
import { CircuitPicker } from '@/components/landing/CircuitPicker';
import { HeroLap } from '@/components/landing/HeroLap';

export default function Home() {
  return (
    <main className="carbon min-h-screen">
      <section className="mx-auto grid min-h-[100svh] max-w-[1440px] gap-10 px-6 py-10 md:px-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-14">
        <div className="flex flex-col justify-between gap-10">
          <div>
            <Wordmark className="w-full max-w-[520px] text-signal" />
            <p className="mt-3 font-timing text-xl tracking-wide text-smoke">Autonomous Race Intelligence</p>
          </div>

          <div className="max-w-[34ch]">
            <p className="text-2xl font-light leading-snug md:text-[1.7rem]">
              Drive real Formula 1 circuits in your browser. A team of AI race engineers watches every lap
              and calls your strategy over the radio.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-6">
              <Link
                href="/drive/monza"
                className="speed-cut inline-flex h-14 items-center bg-red pl-8 pr-10 font-timing text-xl font-semibold text-signal transition-[filter] duration-[var(--dur-wipe)] hover:brightness-110"
              >
                Drive Monza
              </Link>
              <a href="#circuits" className="font-timing text-lg text-smoke underline-offset-4 hover:text-signal hover:underline">
                Choose a circuit
              </a>
            </div>
          </div>

          <p className="font-timing text-base text-smoke">
            Build 0.1: driving and lap timing work today. The AI pit wall is being built next.
          </p>
        </div>

        <div className="min-h-[560px] lg:min-h-0">
          <HeroLap trackId="monza" />
        </div>
      </section>

      <section id="circuits" className="mx-auto max-w-[1440px] px-6 pb-24 pt-8 md:px-12">
        <h2 className="mb-8 text-4xl font-bold italic">Circuits</h2>
        <CircuitPicker />
      </section>

      <footer className="mx-auto max-w-[1440px] px-6 pb-12 font-timing text-sm text-smoke md:px-12">
        Circuit geometry and telemetry from OpenF1 and MultiViewer. UNDERCUT is an independent open-source
        project and is not affiliated with Formula 1 or the FIA.
      </footer>
    </main>
  );
}
