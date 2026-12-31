'use client';

import { useEffect, useRef, useState } from 'react';
import { type Detection, INPUT, decodeDetections, iou, letterbox } from '@/lib/vision/yolo';

interface Result {
  frames: number;
  backend: string;
  detMs: number;
  segMs: number;
  truth: number;
  found: number;
  matched: number;
  segOutputs: string;
}

/** ?dataset=synth-v1&frames=40&threads=2 */
export function VisionBench() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('Loading models…');
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const q = new URLSearchParams(window.location.search);
      const dataset = q.get('dataset') ?? 'synth-v1';
      const count = Number(q.get('frames') ?? 40);
      const ort = await import('onnxruntime-web/wasm'); // plain WASM build: 15 MB instead of the 29 MB WebGPU one
      ort.env.wasm.wasmPaths = '/ort/';
      const threads = crossOriginIsolated ? Number(q.get('threads') ?? 2) : 1; // threads need cross-origin isolation
      ort.env.wasm.numThreads = threads;
      const opts = { executionProviders: ['wasm'] };
      const det = await ort.InferenceSession.create('/models/car-det.onnx', opts);
      const seg = await ort.InferenceSession.create('/models/track-seg.onnx', opts);
      const names: string[] = await fetch(`/api/dev/frames?dataset=${dataset}&list=1`).then((r) => r.json());
      const ctx = canvas.current!.getContext('2d', { willReadFrequently: true })!;
      const r: Result = { frames: 0, backend: `wasm, ${threads} thread${threads > 1 ? 's' : ''}`, detMs: 0, segMs: 0, truth: 0, found: 0, matched: 0, segOutputs: '' };
      for (const name of names.slice(0, count)) {
        if (!alive) return;
        const base = `/api/dev/frames?dataset=${dataset}&name=${name}`;
        const [bmp, labelText] = await Promise.all([fetch(base).then((x) => x.blob()).then(createImageBitmap), fetch(`${base}&kind=labels`).then((x) => x.text())]);
        const w = bmp.width;
        const h = bmp.height;
        canvas.current!.width = w;
        canvas.current!.height = h;
        ctx.drawImage(bmp, 0, 0);
        const lb = letterbox(ctx.getImageData(0, 0, w, h).data, w, h);
        const input = new ort.Tensor('float32', lb.data, [1, 3, INPUT, INPUT]);

        let t = performance.now();
        const out = await det.run({ [det.inputNames[0]!]: input });
        r.detMs += performance.now() - t;
        const head = out[det.outputNames[0]!]!;
        const found = decodeDetections(head.data as Float32Array, head.dims[2]!, head.dims[1]! - 4, lb);

        t = performance.now();
        const so = await seg.run({ [seg.inputNames[0]!]: input });
        r.segMs += performance.now() - t;
        r.segOutputs = seg.outputNames.map((n) => `${n} [${so[n]!.dims.join('x')}]`).join(', ');

        const truth: Detection[] = labelText
          .split('\n')
          .filter(Boolean)
          .map((l) => {
            const [, cx, cy, bw, bh] = l.split(' ').map(Number) as [number, number, number, number, number];
            return { x0: (cx - bw / 2) * w, y0: (cy - bh / 2) * h, x1: (cx + bw / 2) * w, y1: (cy + bh / 2) * h, score: 1, cls: 0 };
          });
        const used = new Set<number>();
        for (const g of truth) {
          const k = found.findIndex((f, i) => !used.has(i) && iou(f, g) >= 0.5);
          if (k >= 0) used.add(k);
        }
        r.frames++;
        r.truth += truth.length;
        r.found += found.length;
        r.matched += used.size;

        ctx.lineWidth = 2;
        ctx.strokeStyle = '#00e5ff';
        truth.forEach((b) => ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0));
        ctx.strokeStyle = '#e8002d';
        found.forEach((b) => ctx.strokeRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4));
        setResult({ ...r });
        setStatus(`Frame ${r.frames} of ${Math.min(count, names.length)}: ${name}`);
      }
      setStatus('Finished.');
      (window as unknown as { __visionBench?: Result }).__visionBench = r;
    })().catch((e) => setStatus(`Error: ${String(e)}`));
    return () => {
      alive = false;
    };
  }, []);

  const avg = (v: number) => (result && result.frames ? (v / result.frames).toFixed(1) : '-');
  return (
    <main className="carbon min-h-screen px-6 py-8 text-signal md:px-10">
      <h1 className="display text-4xl">Vision bench</h1>
      <p className="mt-2 font-timing text-base text-smoke">
        Held-out test frames, shipped models, in this browser. Cyan: true boxes. Red: what car-det found.
      </p>
      <p className="mt-4 font-timing text-base">{status}</p>
      {result && (
        <dl className="mt-3 grid max-w-[720px] grid-cols-2 gap-x-6 gap-y-1 font-timing text-base sm:grid-cols-4">
          <dt className="text-smoke">Backend</dt>
          <dd>{result.backend}</dd>
          <dt className="text-smoke">car-det</dt>
          <dd className="tabular">{avg(result.detMs)} ms</dd>
          <dt className="text-smoke">track-seg</dt>
          <dd className="tabular">{avg(result.segMs)} ms</dd>
          <dt className="text-smoke">Recall at IoU 0.5</dt>
          <dd className="tabular">{result.truth ? ((result.matched / result.truth) * 100).toFixed(0) : '-'}%</dd>
          <dt className="text-smoke">Precision</dt>
          <dd className="tabular">{result.found ? ((result.matched / result.found) * 100).toFixed(0) : '-'}%</dd>
          <dt className="text-smoke">Seg outputs</dt>
          <dd className="col-span-3 text-sm">{result.segOutputs}</dd>
        </dl>
      )}
      <canvas ref={canvas} className="mt-4 w-full max-w-[960px] bg-tarmac" />
    </main>
  );
}
