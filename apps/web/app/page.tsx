import { Hero } from '@/components/landing/Hero';
import { CircuitPicker } from '@/components/landing/CircuitPicker';
import { HeroLap } from '@/components/landing/HeroLap';

export default function Home() {
  return (
    <main className="carbon min-h-screen">
      <Hero />

      <section className="mx-auto grid max-w-[1440px] gap-10 px-6 py-20 md:px-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="flex flex-col gap-6">
          <h2 className="text-4xl font-bold italic leading-tight">Built from real telemetry</h2>
          <p className="max-w-[40ch] text-xl font-light leading-snug text-signal">
            Every circuit is rebuilt from the cars&apos; own position data, elevation included. Here is last year&apos;s
            pole lap at Monza, replayed at its real speed.
          </p>
          <p className="font-timing text-base text-smoke">
            Build 0.4: races against seven AI drivers with tyre wear, energy and broadcast cameras. The AI pit wall comes next.
          </p>
        </div>
        <div className="min-h-[560px]">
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
