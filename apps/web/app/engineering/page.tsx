import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';
import { LiveSystem } from '@/components/engineering/LiveSystem';
import { EVALS } from '@/lib/engineering/evals';

export const metadata: Metadata = { title: 'Engineering | UNDERCUT' };

const REPO = 'https://github.com/vardhanrote/undercut';

const SPEEDS = [
  { name: 'Reflex', hz: '120 Hz', where: 'Browser', what: 'A deterministic physics simulator: same seed and inputs, same race, bit for bit. AI drivers, tyres, energy, contact.' },
  { name: 'Perception', hz: '5–10 Hz', where: 'Web Worker', what: 'Two YOLO11n models (car boxes, track surface) in ONNX Runtime, a Kalman tracker, and gap and colour estimates from the boxes.' },
  { name: 'Tactical', hz: '2 Hz', where: 'Browser', what: 'Plain TypeScript rules: pit window, tyre cliff, gaps, incidents. Decides when the crew is worth waking, and speaks for it when the models can\u2019t.' },
  { name: 'Strategic', hz: 'on events', where: 'Server', what: 'LangGraph agents with Zod schemas on every edge, a model per job (Groq for the radio, Gemini for reasoning), timeouts and rule-based fallbacks.' },
];

const BUILT = [
  ['Garage', 'An autonomous Setup Engineer: hypothesis, experiment in the headless simulator (5 laps × 3 seeds), a Welch t-test critic, and a report. Keeps only changes bigger than the noise.', '/garage'],
  ['Steward', 'RAG over the game\u2019s own sporting code (Gemini embeddings, BM25 fallback). Evidence from the race recording; guard rails reject penalties the cited article doesn\u2019t allow.', null],
  ['What-If', 'The race world packed at every lap and re-raced in a worker with one decision changed, so only the decision differs.', null],
  ['Broadcast Lab', 'The race\u2019s car detector and tracker on a clip of your own, entirely in your browser.', '/lab'],
] as const;

export default function EngineeringPage() {
  return (
    <main className="carbon flex min-h-[100svh] flex-col gap-10 pb-16">
      <header className="flex items-center justify-between gap-6 px-6 pt-6 md:px-10 md:pt-8">
        <Link href="/" aria-label="UNDERCUT home" className="text-signal transition-colors duration-[var(--dur-wipe)] hover:text-red">
          <Wordmark className="h-6 w-auto md:h-7" />
        </Link>
        <Link href="/race" className="speed-cut bg-asphalt py-1 pl-3 pr-6 font-timing text-base text-signal hover:text-red">
          Race
        </Link>
      </header>

      <section className="px-6 md:px-10">
        <h1 className="display text-5xl md:text-7xl">Engineering</h1>
        <p className="mt-3 max-w-3xl text-xl leading-snug">
          How a team of AI agents runs a pit wall without slowing a 60 fps game down, and how we check that what they say is right.
        </p>
      </section>

      <section className="px-6 md:px-10">
        <h2 className="display mb-4 text-3xl md:text-4xl">The system, running</h2>
        <LiveSystem />
      </section>

      <section className="px-6 md:px-10">
        <h2 className="display mb-4 text-3xl md:text-4xl">Four speeds, kept apart</h2>
        <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {SPEEDS.map((s) => (
            <li key={s.name} className="bg-asphalt p-4">
              <p className="flex items-baseline justify-between font-timing">
                <span className="text-xl font-semibold">{s.name}</span>
                <span className="tabular font-mono text-sm text-red">{s.hz}</span>
              </p>
              <p className="font-timing text-sm text-smoke">{s.where}</p>
              <p className="mt-2 text-[15px] leading-snug">{s.what}</p>
            </li>
          ))}
        </ol>
        <p className="mt-3 max-w-3xl text-[15px] leading-snug">A model is never called from the per-frame path. When the free model quota runs out, the radio keeps going on the tactical rules: the crew gets quieter, never silent.</p>
      </section>

      <section className="px-6 md:px-10">
        <h2 className="display mb-1 text-3xl md:text-4xl">Evals</h2>
        <p className="mb-4 max-w-3xl text-[15px] leading-snug">
          Each agent has fixed scenarios with known right answers, checked in code rather than by another model. The evals without models run in CI on every push to main; the live ones run weekly.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse bg-asphalt text-left">
            <thead>
              <tr className="border-b border-graphite font-timing text-sm text-smoke">
                <th className="px-4 py-2 font-normal">Eval</th>
                <th className="px-4 py-2 font-normal">What it checks</th>
                <th className="px-4 py-2 text-right font-normal">Result</th>
                <th className="px-4 py-2 font-normal">Runs</th>
              </tr>
            </thead>
            <tbody>
              {EVALS.map((e) => (
                <tr key={e.name} className="border-b border-graphite/60 align-top last:border-0">
                  <td className="px-4 py-3 font-timing text-base font-semibold">{e.name}</td>
                  <td className="max-w-[46ch] px-4 py-3 text-[15px] leading-snug">
                    {e.what}
                    <code className="mt-1 block font-mono text-xs text-smoke">{e.command}</code>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="tabular block font-mono text-2xl">{e.score}</span>
                    <span className="block max-w-[28ch] font-timing text-xs text-smoke">{e.detail}</span>
                    <span className="block font-timing text-xs text-smoke">{e.date}</span>
                  </td>
                  <td className="px-4 py-3 font-timing text-sm">{e.ci === 'push' ? 'CI, every push to main' : e.ci === 'weekly' ? 'CI, weekly (live models)' : 'By hand'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="px-6 md:px-10">
        <h2 className="display mb-4 text-3xl md:text-4xl">Also in the box</h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {BUILT.map(([name, what, href]) => (
            <li key={name} className="bg-asphalt p-4">
              <p className="font-timing text-xl font-semibold">
                {href ? (
                  <Link href={href} className="underline-offset-4 hover:text-red hover:underline">
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </p>
              <p className="mt-1 text-[15px] leading-snug">{what}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="px-6 md:px-10">
        <h2 className="display mb-2 text-3xl md:text-4xl">Read the code</h2>
        <p className="max-w-3xl text-[15px] leading-snug">
          Open source under AGPL-3.0. The design document, the model cards and every eval are in the{' '}
          <a href={REPO} className="font-semibold underline underline-offset-4 hover:text-red">
            repository
          </a>
          : start with{' '}
          <a href={`${REPO}/blob/main/docs/PLAN.md`} className="underline underline-offset-4 hover:text-red">
            the plan
          </a>{' '}
          and{' '}
          <a href={`${REPO}/blob/main/MODELS.md`} className="underline underline-offset-4 hover:text-red">
            the model cards
          </a>
          . Free tiers only: Groq, Gemini, Upstash, Langfuse, Vercel.
        </p>
      </section>
    </main>
  );
}
