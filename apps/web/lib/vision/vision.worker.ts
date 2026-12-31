/// <reference lib="webworker" />
/**
 * The perception worker: runs car-det (and, when asked, track-seg) with ONNX Runtime Web off
 * the main thread, so the 60 Hz game loop never waits for a model.
 *
 * In:  { type: 'init' }  then  { type: 'frame', id, linear: Float32Array, seg, wantImage }
 * Out: { type: 'ready', threads } | { type: 'result', ... } | { type: 'error', message }
 */
import * as ort from 'onnxruntime-web/wasm';
import { meanColour, toneMapFrame, toTensor } from './frame';
import { FRAME } from './sensors';
import { decodeDetections, decodeSegmentation, INPUT } from './yolo';

export interface WorkerDetection {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
  colour: [number, number, number] | null;
}

export type WorkerIn = { type: 'init' } | { type: 'frame'; id: number; linear: Float32Array; seg: boolean; wantImage: boolean };

export type WorkerOut =
  | { type: 'ready'; threads: number }
  | {
      type: 'result';
      id: number;
      dets: WorkerDetection[];
      /** Class map at 80 x 80 (0 none, 1 track, 2 kerb, 3 run-off, 4 grass), when seg ran. */
      seg: Uint8Array | null;
      detMs: number;
      segMs: number;
      image: Uint8ClampedArray | null;
    }
  | { type: 'error'; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let det: ort.InferenceSession | null = null;
let seg: ort.InferenceSession | null = null;

const post = (m: WorkerOut, transfer: Transferable[] = []) => ctx.postMessage(m, transfer);

async function init() {
  ort.env.wasm.wasmPaths = '/ort/';
  // Threads need cross-origin isolation (the race page sends COOP/COEP); two is the laptop's core count.
  const threads = self.crossOriginIsolated ? Math.min(2, navigator.hardwareConcurrency || 1) : 1;
  ort.env.wasm.numThreads = threads;
  const opts: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  det = await ort.InferenceSession.create('/models/car-det.onnx', opts);
  seg = await ort.InferenceSession.create('/models/track-seg.onnx', opts);
  post({ type: 'ready', threads });
}

async function frame(m: Extract<WorkerIn, { type: 'frame' }>) {
  if (!det || !seg) return;
  const rgba = toneMapFrame(m.linear, FRAME, FRAME);
  const input = new ort.Tensor('float32', toTensor(rgba, INPUT), [1, 3, INPUT, INPUT]);

  let t = performance.now();
  const out = await det.run({ [det.inputNames[0]!]: input });
  const detMs = performance.now() - t;
  const head = out[det.outputNames[0]!]!;
  const dets: WorkerDetection[] = decodeDetections(head.data as Float32Array, head.dims[2]!, head.dims[1]! - 4, { scale: 1, padX: 0, padY: 0 }, 0.3).map((d) => ({
    x0: d.x0,
    y0: d.y0,
    x1: d.x1,
    y1: d.y1,
    score: d.score,
    colour: meanColour(rgba, FRAME, d),
  }));

  let map: Uint8Array | null = null;
  let segMs = 0;
  if (m.seg) {
    t = performance.now();
    const so = await seg.run({ [seg.inputNames[0]!]: input });
    segMs = performance.now() - t;
    const o0 = so[seg.outputNames[0]!]!;
    const o1 = so[seg.outputNames[1]!]!;
    const nm = o1.dims[1]!;
    map = decodeSegmentation(o0.data as Float32Array, o1.data as Float32Array, o0.dims[2]!, o0.dims[1]! - 4 - nm, nm, o1.dims[2]!);
  }

  const transfer: Transferable[] = [];
  if (map) transfer.push(map.buffer);
  if (m.wantImage) transfer.push(rgba.buffer);
  post({ type: 'result', id: m.id, dets, seg: map, detMs, segMs, image: m.wantImage ? rgba : null }, transfer);
}

// One message at a time: the main thread only sends a frame after the last result came back.
ctx.onmessage = (e: MessageEvent<WorkerIn>) => {
  const m = e.data;
  const job = m.type === 'init' ? init() : frame(m);
  job.catch((err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
};
