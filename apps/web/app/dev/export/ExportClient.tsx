'use client';

import { useEffect, useRef, useState } from 'react';
import type { ExportProgress, FrameExporter } from '@/lib/vision/exporter';

/**
 * Query string: ?dataset=synth-v1&frames=4000&seed=1&autostart=1
 * Frames are written to tools/vision-py/datasets/<dataset>/ by the dev API route.
 */
export function ExportClient() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const exporter = useRef<FrameExporter | null>(null);
  const [dataset, setDataset] = useState('synth-v1');
  const [frames, setFrames] = useState(4000);
  const [seed, setSeed] = useState(1);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');

  const start = async (opts?: { dataset: string; frames: number; seed: number }) => {
    if (!canvas.current || state === 'running') return;
    const o = opts ?? { dataset, frames, seed };
    setState('running');
    setError('');
    const { FrameExporter } = await import('@/lib/vision/exporter');
    const ex = new FrameExporter(canvas.current, { ...o, onProgress: setProgress });
    exporter.current = ex;
    try {
      await ex.run();
      setState('done');
    } catch (e) {
      setError(String(e));
      setState('error');
    }
  };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const o = { dataset: q.get('dataset') ?? 'synth-v1', frames: Number(q.get('frames') ?? 4000), seed: Number(q.get('seed') ?? 1) };
    setDataset(o.dataset);
    setFrames(o.frames);
    setSeed(o.seed);
    (window as unknown as { __undercutExport?: () => { state: string; progress: ExportProgress | null } }).__undercutExport = () => ({
      state: stateRef.current,
      progress: progressRef.current,
    });
    if (q.get('autostart') === '1') void start(o);
    return () => exporter.current?.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mirrors for the automation hook above.
  const stateRef = useRef(state);
  const progressRef = useRef(progress);
  stateRef.current = state;
  progressRef.current = progress && { ...progress, image: '' };

  return (
    <main className="carbon min-h-screen px-6 py-8 text-signal md:px-10">
      <h1 className="display text-4xl">Vision exporter</h1>
      <p className="mt-2 max-w-[70ch] font-timing text-base text-smoke">
        Renders races on autopilot and saves labelled frames (picture, car boxes, track class mask) to
        tools/vision-py/datasets/{dataset}/. Dev only.
      </p>
      <div className="mt-6 flex flex-wrap items-end gap-4 font-timing">
        <label className="flex flex-col text-sm text-smoke">
          Dataset
          <input className="bg-asphalt px-2 py-1 text-base text-signal" value={dataset} onChange={(e) => setDataset(e.target.value)} />
        </label>
        <label className="flex flex-col text-sm text-smoke">
          Frames
          <input type="number" className="w-28 bg-asphalt px-2 py-1 text-base text-signal" value={frames} onChange={(e) => setFrames(Number(e.target.value))} />
        </label>
        <label className="flex flex-col text-sm text-smoke">
          Seed
          <input type="number" className="w-20 bg-asphalt px-2 py-1 text-base text-signal" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
        </label>
        {state === 'running' ? (
          <button type="button" className="speed-cut bg-tarmac py-2 pl-5 pr-9 text-lg text-paper" onClick={() => exporter.current?.stop()}>
            Stop
          </button>
        ) : (
          <button type="button" className="speed-cut bg-red py-2 pl-5 pr-9 text-lg font-semibold text-paper" onClick={() => void start()}>
            Start export
          </button>
        )}
      </div>
      <p className="mt-4 font-timing text-base" aria-live="polite">
        {state === 'idle' && 'Ready.'}
        {progress && `${progress.done} / ${progress.total} frames · race ${progress.race + 1} · ${progress.track} · ${progress.time} · ${progress.view} view · ${progress.cars} cars labelled`}
        {state === 'done' && ' · Finished.'}
        {state === 'error' && <span className="text-red"> {error}</span>}
      </p>
      <canvas ref={canvas} width={640} height={360} className="mt-4 w-full max-w-[960px] bg-tarmac" />
    </main>
  );
}
