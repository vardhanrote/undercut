import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="carbon grid min-h-dvh place-items-center px-6 text-signal">
      <div className="max-w-md">
        <p className="font-timing text-lg text-red">404</p>
        <h1 className="mt-2 text-4xl font-black italic">This page isn&apos;t on the calendar</h1>
        <p className="mt-4 text-lg text-smoke">The circuit or page you asked for doesn&apos;t exist. Pick one of the circuits you can drive today.</p>
        <Link href="/#circuits" className="speed-cut mt-8 inline-block bg-red text-paper px-6 py-3 text-lg font-bold">
          Choose a circuit
        </Link>
      </div>
    </main>
  );
}
