/// <reference lib="webworker" />
/**
 * Broadcast Lab worker: the race's car detector (car-det) on frames of a clip the visitor chose.
 * The clip never leaves the browser: frames come in as pixels and only boxes go back.
 *
 * In:  { type: 'init' }  then  { type: 'frame', id, rgba, w, h, minScore }
 * Out: { type: 'ready', threads } | { type: 'result', id, dets, ms } | { type: 'error', message }
 */
import * as ort from 'onnxruntime-web/wasm';
import { decodeDetections, letterbox, INPUT } from '@/lib/vision/yolo';

export interface LabDetection {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
}

export type LabIn = { type: 'init' } | { type: 'frame'; id: number; rgba: Uint8ClampedArray; w: number; h: number; minScore: number };
export type LabOut = { type: 'ready'; threads: number } | { type: 'result'; id: number; dets: LabDetection[]; ms: number } | { type: 'error'; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let det: ort.InferenceSession | null = null;
const post = (m: LabOut) => ctx.postMessage(m);

async function init() {
  ort.env.wasm.wasmPaths = '/ort/';
  const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.wasm.numThreads = threads;
  det = await ort.InferenceSession.create('/models/car-det.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  post({ type: 'ready', threads });
}

async function frame(m: Extract<LabIn, { type: 'frame' }>) {
  if (!det) return;
  const lb = letterbox(m.rgba, m.w, m.h, INPUT);
  const t = performance.now();
  const out = await det.run({ [det.inputNames[0]!]: new ort.Tensor('float32', lb.data, [1, 3, INPUT, INPUT]) });
  const ms = performance.now() - t;
  const head = out[det.outputNames[0]!]!;
  const dets = decodeDetections(head.data as Float32Array, head.dims[2]!, head.dims[1]! - 4, lb, m.minScore).map(({ x0, y0, x1, y1, score }) => ({ x0, y0, x1, y1, score }));
  post({ type: 'result', id: m.id, dets, ms });
}

ctx.onmessage = (e: MessageEvent<LabIn>) => {
  const m = e.data;
  (m.type === 'init' ? init() : frame(m)).catch((err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
};
