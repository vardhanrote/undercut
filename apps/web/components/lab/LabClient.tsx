'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LabDetection, LabIn, LabOut } from '@/lib/lab/lab.worker';
import { Tracker, type Track } from '@/lib/vision/tracker';

/** Frames go to the model at most this wide (the model sees 320 px anyway). */
const MAX_W = 640;
const HISTORY = 150;
/** Track colours, by id: token names, read once from the stylesheet. */
const TRACK_TOKENS = ['--color-red', '--color-deploy', '--color-yellow', '--color-green', '--color-purple', '--color-harvest'];

type Source = { kind: 'video' | 'image'; url: string; name: string };
type Status = 'loading' | 'ready' | 'error';

interface Stats {
  ms: number;
  hz: number;
  cars: number;
  tracks: number;
  frames: number;
}

/** Where a natural-size frame sits inside an element drawn with object-fit: contain. */
function contained(elW: number, elH: number, w: number, h: number) {
  const s = Math.min(elW / w, elH / h);
  return { s, ox: (elW - w * s) / 2, oy: (elH - h * s) / 2 };
}

export function LabClient() {
  const [status, setStatus] = useState<Status>('loading');
  const [threads, setThreads] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [minScore, setMinScore] = useState(0.3);
  const [stats, setStats] = useState<Stats>({ ms: 0, hz: 0, cars: 0, tracks: 0, frames: 0 });
  const [history, setHistory] = useState<number[]>([]);
  const [dragging, setDragging] = useState(false);

  const worker = useRef<Worker | null>(null);
  const busy = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const overlay = useRef<HTMLCanvasElement | null>(null);
  const grab = useRef<HTMLCanvasElement | null>(null);
  const tracker = useRef(new Tracker());
  const shown = useRef<{ boxes: (LabDetection & { id?: number })[]; w: number; h: number }>({ boxes: [], w: 1, h: 1 });
  const last = useRef({ t: -1, at: 0, id: 0, msAvg: 0, hzAvg: 0, frames: 0 });
  /** Tracker id → the number shown (Car 1, Car 2, … in order of confirmation). */
  const numbers = useRef(new Map<number, number>());
  const colours = useRef<string[]>([]);
  const pumpRef = useRef<(() => void) | null>(null);
  const scoreRef = useRef(minScore);
  scoreRef.current = minScore;

  // The model loads once, off the main thread.
  useEffect(() => {
    const w = new Worker(new URL('../../lib/lab/lab.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<LabOut>) => onResult(e.data);
    w.postMessage({ type: 'init' } satisfies LabIn);
    const css = getComputedStyle(document.documentElement);
    colours.current = TRACK_TOKENS.map((t) => css.getPropertyValue(t).trim());
    return () => w.terminate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one worker for the page
  }, []);

  const draw = useCallback(() => {
    const c = overlay.current;
    const el = videoRef.current ?? imageRef.current;
    if (!c || !el) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = el.getBoundingClientRect();
    if (c.width !== Math.round(rect.width * dpr) || c.height !== Math.round(rect.height * dpr)) {
      c.width = Math.round(rect.width * dpr);
      c.height = Math.round(rect.height * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, rect.width, rect.height);
    const { boxes, w, h } = shown.current;
    const { s, ox, oy } = contained(rect.width, rect.height, w, h);
    g.font = '600 13px "Barlow Condensed", sans-serif';
    for (const b of boxes) {
      const colour = b.id !== undefined ? colours.current[b.id % colours.current.length]! : colours.current[0]!;
      const x = ox + b.x0 * s;
      const y = oy + b.y0 * s;
      const bw = (b.x1 - b.x0) * s;
      const bh = (b.y1 - b.y0) * s;
      g.strokeStyle = colour;
      g.lineWidth = 2;
      g.strokeRect(x, y, bw, bh);
      const label = `${b.id !== undefined ? `Car ${b.id} ` : ''}${Math.round(b.score * 100)}%`;
      const tw = g.measureText(label).width + 8;
      g.fillStyle = colour;
      g.fillRect(x - 1, y - 17, tw, 17);
      g.fillStyle = colours.current[0] === colour || b.id === undefined ? '#ffffff' : '#141414';
      g.fillText(label, x + 3, y - 4);
    }
  }, []);

  function onResult(m: LabOut) {
    if (m.type === 'ready') {
      setStatus('ready');
      setThreads(m.threads);
      return;
    }
    if (m.type === 'error') {
      setStatus('error');
      setError(m.message);
      busy.current = false;
      return;
    }
    busy.current = false;
    const L = last.current;
    const v = videoRef.current;
    const now = performance.now();
    L.msAvg = L.msAvg ? L.msAvg * 0.8 + m.ms * 0.2 : m.ms;
    if (L.at) L.hzAvg = L.hzAvg ? L.hzAvg * 0.8 + (1000 / (now - L.at)) * 0.2 : 1000 / (now - L.at);
    L.at = now;
    L.frames++;
    let boxes: (LabDetection & { id?: number })[] = m.dets;
    if (v) {
      const t = v.currentTime;
      const dt = L.t < 0 || t < L.t || t - L.t > 1 ? 0 : t - L.t;
      // A seek or the clip looping: start tracking afresh.
      if (dt === 0 && L.t >= 0) {
        tracker.current.reset();
        numbers.current.clear();
      }
      L.t = t;
      const tracks: Track[] = tracker.current.update(m.dets, Math.max(dt, 1 / 30));
      const nums = numbers.current;
      boxes = tracks
        .filter((tr) => tr.confirmed)
        .map((tr) => {
          if (!nums.has(tr.id)) nums.set(tr.id, nums.size + 1);
          return { ...tr.box, id: nums.get(tr.id)! };
        });
    }
    shown.current = { ...shown.current, boxes };
    draw();
    setStats({ ms: L.msAvg, hz: L.hzAvg, cars: boxes.length, tracks: numbers.current.size, frames: L.frames });
    setHistory((h) => [...h.slice(-(HISTORY - 1)), m.dets.length]);
    // Next frame now; a short pause first if the video hasn't moved on yet.
    setTimeout(() => pumpRef.current?.(), 0);
  }

  /** Sends the frame on screen to the model, if the model is free. */
  const send = useCallback((el: HTMLVideoElement | HTMLImageElement) => {
    if (busy.current || !worker.current) return;
    const nw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const nh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (!nw || !nh) return;
    const k = Math.min(1, MAX_W / nw);
    const w = Math.round(nw * k);
    const h = Math.round(nh * k);
    const c = (grab.current ??= document.createElement('canvas'));
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(el, 0, 0, w, h);
    const rgba = g.getImageData(0, 0, w, h).data;
    busy.current = true;
    shown.current = { boxes: shown.current.boxes, w, h };
    worker.current.postMessage({ type: 'frame', id: ++last.current.id, rgba, w, h, minScore: scoreRef.current } satisfies LabIn, [rgba.buffer]);
  }, []);

  // Video: the model pulls frames. Each result asks for the next one straight away (so a
  // hidden or slow page doesn't hold it back); play and seek start it again after a pause.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || source?.kind !== 'video' || status !== 'ready') return;
    let lastT = -1;
    const pump = () => {
      if (busy.current || v.readyState < 2) return;
      if (v.paused && v.currentTime === lastT) return;
      lastT = v.currentTime;
      send(v);
    };
    pumpRef.current = pump;
    const events = ['loadeddata', 'play', 'seeked'] as const;
    for (const e of events) v.addEventListener(e, pump);
    pump();
    return () => {
      pumpRef.current = null;
      for (const e of events) v.removeEventListener(e, pump);
    };
  }, [source, status, send]);

  // A still: one pass, and again when the threshold changes.
  useEffect(() => {
    const img = imageRef.current;
    if (!img || source?.kind !== 'image' || status !== 'ready') return;
    const run = () => send(img);
    if (img.complete) run();
    else img.onload = run;
  }, [source, status, minScore, send]);

  useEffect(() => {
    const onResize = () => draw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [draw]);

  function open(file: File | undefined) {
    if (!file) return;
    const kind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : null;
    if (!kind) {
      setError('That file is not a video or an image. Try an MP4, WebM, JPG or PNG.');
      return;
    }
    setError(null);
    if (source) URL.revokeObjectURL(source.url);
    tracker.current.reset();
    last.current = { t: -1, at: 0, id: 0, msAvg: 0, hzAvg: 0, frames: 0 };
    numbers.current.clear();
    shown.current = { boxes: [], w: 1, h: 1 };
    setHistory([]);
    setStats({ ms: 0, hz: 0, cars: 0, tracks: 0, frames: 0 });
    setSource({ kind, url: URL.createObjectURL(file), name: file.name });
  }

  const peak = Math.max(4, ...history);

  return (
    <div className="grid flex-1 gap-4 px-6 pb-8 md:px-10 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-3">
        <div
          className={`relative grid aspect-video w-full place-items-center overflow-hidden bg-tarmac ${dragging ? 'outline outline-2 outline-red' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            open(e.dataTransfer.files[0]);
          }}
        >
          {source?.kind === 'video' && (
            // A visitor's own clip: no captions to offer.
            // eslint-disable-next-line jsx-a11y/media-has-caption
            <video key={source.url} ref={videoRef} src={source.url} className="absolute inset-0 h-full w-full object-contain" controls muted playsInline autoPlay loop />
          )}
          {source?.kind === 'image' && (
            // eslint-disable-next-line @next/next/no-img-element -- a local blob, nothing to optimise
            <img key={source.url} ref={imageRef} src={source.url} alt={source.name} className="absolute inset-0 h-full w-full object-contain" />
          )}
          {source && <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />}
          {!source && (
            <label className="flex cursor-pointer flex-col items-center gap-3 p-8 text-center text-paper">
              <span className="display text-3xl md:text-4xl">Drop a race clip here</span>
              <span className="max-w-md font-timing text-base text-paper/70">Onboard, TV or a phone video of a race. It plays and is analysed in this browser: nothing is uploaded.</span>
              <span className="speed-cut mt-2 bg-red py-2 pl-5 pr-9 font-timing text-lg font-semibold text-paper">Choose a file</span>
              <input type="file" accept="video/*,image/*" className="sr-only" onChange={(e) => open(e.target.files?.[0])} />
            </label>
          )}
        </div>
        {source && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="truncate font-timing text-sm text-smoke">{source.name}</p>
            <label className="cursor-pointer font-timing text-sm text-signal underline underline-offset-4 hover:text-red">
              Try another file
              <input type="file" accept="video/*,image/*" className="sr-only" onChange={(e) => open(e.target.files?.[0])} />
            </label>
          </div>
        )}
        {error && <p className="bg-asphalt px-3 py-2 font-timing text-sm text-red">{error}</p>}
      </div>

      <aside className="flex flex-col gap-3">
        <section className="bg-asphalt p-4">
          <h2 className="font-timing text-lg font-semibold">Detector</h2>
          <p className="mt-1 font-timing text-sm text-smoke">
            {status === 'loading' ? 'Loading the model (10 MB)…' : status === 'error' ? 'The model failed to load.' : `car-det v1 on ${threads} CPU thread${threads > 1 ? 's' : ''}, in this browser`}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
            {[
              ['Cars in frame', String(stats.cars)],
              ['Cars followed', source?.kind === 'video' ? String(stats.tracks) : '–'],
              ['Model time', stats.ms ? `${Math.round(stats.ms)} ms` : '–'],
              ['Frames a second', stats.hz ? stats.hz.toFixed(1) : '–'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="font-timing text-xs text-smoke">{k}</dt>
                <dd className="tabular font-mono text-2xl">{v}</dd>
              </div>
            ))}
          </dl>
          {history.length > 1 && (
            <figure className="mt-3">
              <svg viewBox={`0 0 ${HISTORY} 40`} preserveAspectRatio="none" className="h-10 w-full" role="img" aria-label={`Cars detected per analysed frame, last ${history.length} frames`}>
                <polyline
                  fill="none"
                  stroke="var(--color-red)"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  points={history.map((n, i) => `${i + HISTORY - history.length},${40 - (n / peak) * 36}`).join(' ')}
                />
              </svg>
              <figcaption className="font-timing text-xs text-smoke">Cars detected per analysed frame (peak {peak})</figcaption>
            </figure>
          )}
          <label className="mt-4 block font-timing text-sm">
            <span className="flex justify-between">
              Confidence threshold <span className="tabular font-mono">{Math.round(minScore * 100)}%</span>
            </span>
            <input type="range" min={0.1} max={0.7} step={0.05} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="mt-1 w-full accent-[var(--color-red)]" />
          </label>
        </section>
        <section className="bg-asphalt p-4">
          <h2 className="font-timing text-lg font-semibold">What to expect</h2>
          <p className="mt-1 text-[15px] leading-snug">
            This is the same detector the AI pit crew uses to see rivals in the race. It learned only from frames rendered by UNDERCUT, never from real footage, so real cars with real liveries, crowds and TV graphics are a test it never practised for.
          </p>
          <p className="mt-2 text-[15px] leading-snug">
            Boxes that stay with a car get a number: that is the tracker (a Kalman filter per car, matched frame to frame). Lower the threshold to see what the model is unsure about.
          </p>
        </section>
      </aside>
    </div>
  );
}
