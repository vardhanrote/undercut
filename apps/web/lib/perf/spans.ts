/**
 * Where a frame's time goes, for the `?perf` meter. Off unless the meter turns it on, so the
 * game pays one boolean check per span. Each span adds its time to a bucket; the meter takes
 * the buckets once a frame and files them against that frame.
 */
export type SpanName = 'sim' | 'draw' | 'hud' | 'radio';

const state = { on: false, acc: { sim: 0, draw: 0, hud: 0, radio: 0 } as Record<SpanName, number> };

export function setSpans(on: boolean) {
  state.on = on;
}

export function spansOn() {
  return state.on;
}

export function spanAdd(name: SpanName, ms: number) {
  if (state.on) state.acc[name] += ms;
}

export function timed<T>(name: SpanName, fn: () => T): T {
  if (!state.on) return fn();
  const t = performance.now();
  try {
    return fn();
  } finally {
    state.acc[name] += performance.now() - t;
  }
}

/**
 * Times the React render that a store notification triggers. React renders a
 * useSyncExternalStore update in a microtask queued during `notify`, so microtasks queued
 * just before and just after it bracket that render (microtasks run in order).
 */
export function timedNotify(name: SpanName, notify: () => void) {
  if (!state.on) return notify();
  let t0 = 0;
  queueMicrotask(() => (t0 = performance.now()));
  notify();
  queueMicrotask(() => spanAdd(name, performance.now() - t0));
}

/** The buckets since the last call, zeroed. Writes into `out` to avoid allocating per frame. */
export function takeSpans(out: Record<SpanName, number>) {
  for (const k of Object.keys(state.acc) as SpanName[]) {
    out[k] = state.acc[k];
    state.acc[k] = 0;
  }
  return out;
}
