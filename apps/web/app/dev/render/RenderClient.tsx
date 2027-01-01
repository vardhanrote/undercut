'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { AutoDriver } from '@undercut/sim';
import type { TrackId } from '@undercut/data';
import type { TimeOfDay } from '@undercut/trackside';
import { DriveSession } from '@/lib/game/session';
import { highlights, type Highlight } from '@/lib/replay/director';
import { ReplayPlayer } from '@/lib/replay/player';

const DriveScene = dynamic(() => import('@/components/drive/DriveScene'), { ssr: false });

const W = 1920;
const H = 1080;
const FPS = 30;
const TITLE_S = 3.5;
const END_S = 4.5;
const FADE_S = 0.6;
const SITE = 'undercut-henna-five.vercel.app';

type Stage =
  | { kind: 'idle' }
  | { kind: 'racing'; lap: number; of: number }
  | { kind: 'loading' }
  | { kind: 'rendering'; frame: number; frames: number; msPerFrame: number }
  | { kind: 'saving' }
  | { kind: 'done'; file: string; bytes: number; seconds: number; codec: string }
  | { kind: 'error'; message: string };

interface Film {
  session: DriveSession;
  reel: Highlight[];
  player: ReplayPlayer;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Races the whole thing headless (AI driving the player's car too), recording poses at 60 Hz. */
async function raceForFilm(track: TrackId, laps: number, onLap: (lap: number) => void): Promise<Film> {
  const session = new DriveSession(track, undefined, laps, { replayHz: 60 });
  const ai = new AutoDriver(session.track, session.car.params);
  session.controlOverride = () => ai.control(session.car);
  session.input.onFirstInput?.();
  let afterFinish = 0;
  for (let step = 0; step < 60 * 60 * 40; step++) {
    session.update(1 / 60);
    if (session.phase === 'finished') afterFinish += 1 / 60;
    if (afterFinish > 25 || session.race.cars.every((c) => c.finished)) break;
    if (step % 1200 === 0) {
      onLap(Math.max(1, session.car.timing.lap));
      await sleep(0);
    }
  }
  const rec = session.recorder.build();
  const reel = filmReel(highlights(rec, session.teams.map((t, i) => (i === 0 ? 'YOU' : t.driver.code)), 24, 10));
  const player = new ReplayPlayer(rec, reel);
  return { session, reel, player };
}

/**
 * The debrief's Director favours the player's own moves; a film wants variety. Keep the start
 * and the finish, at most one highlight per pair of cars, then the best of the rest, in race order.
 */
export function filmReel(all: Highlight[], max = 7): Highlight[] {
  const pair = (h: Highlight) => `${[...h.cars].sort((a, b) => a - b).join('-')}`;
  const chosen: Highlight[] = [];
  const seen = new Set<string>();
  const take = (h: Highlight | undefined) => {
    if (!h || chosen.includes(h) || chosen.some((c) => c.startT < h.endT && h.startT < c.endT)) return;
    if (h.kind !== 'start' && h.kind !== 'finish' && seen.has(pair(h))) return;
    chosen.push(h);
    seen.add(pair(h));
  };
  take(all.find((h) => h.kind === 'start'));
  take(all.find((h) => h.kind === 'finish'));
  for (const h of [...all].sort((a, b) => b.score - a.score)) if (chosen.length < max) take(h);
  return chosen.sort((a, b) => a.startT - b.startT);
}

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Broadcast graphics drawn over each frame: title card, captions, end card. Colours from the tokens. */
function painter(ctx: CanvasRenderingContext2D, trackName: string) {
  const c = {
    carbon: cssVar('--color-carbon'),
    asphalt: cssVar('--color-asphalt'),
    signal: cssVar('--color-signal'),
    smoke: cssVar('--color-smoke'),
    red: cssVar('--color-red'),
    tarmac: cssVar('--color-tarmac'),
  };
  const display = cssVar('--font-titillium');
  const timing = cssVar('--font-barlow');

  const wordmark = (x: number, y: number, size: number, colour: string) => {
    ctx.save();
    ctx.font = `italic 900 ${size}px ${display}`;
    ctx.fillStyle = colour;
    ctx.textBaseline = 'alphabetic';
    const s = size / 112;
    ctx.fillText('UNDERCUT', x, y);
    // The slice through the U: a 12° cut, with the red edge beside it.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.moveTo(x + 38 * s, y + 26 * s);
    ctx.lineTo(x + 52 * s, y + 26 * s);
    ctx.lineTo(x + 80 * s, y - 100 * s);
    ctx.lineTo(x + 66 * s, y - 100 * s);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = c.red;
    ctx.beginPath();
    ctx.moveTo(x + 52 * s, y + 26 * s);
    ctx.lineTo(x + 57 * s, y + 26 * s);
    ctx.lineTo(x + 85 * s, y - 100 * s);
    ctx.lineTo(x + 80 * s, y - 100 * s);
    ctx.fill();
    ctx.restore();
  };

  /** A speed-cut panel: the right edge slanted 12°, like the HUD. */
  const panel = (x: number, y: number, w: number, h: number, fill: string) => {
    const slant = Math.tan((12 * Math.PI) / 180) * h;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w + slant, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.fill();
  };

  return {
    title(k: number) {
      ctx.fillStyle = c.carbon;
      ctx.fillRect(0, 0, W, H);
      const ease = 1 - Math.pow(1 - Math.min(1, k * 2.2), 3);
      wordmark(180 - (1 - ease) * 60, 560, 200, c.signal);
      ctx.globalAlpha = Math.min(1, Math.max(0, k * 2.2 - 0.5));
      ctx.fillStyle = c.signal;
      ctx.font = `600 52px ${display}`;
      ctx.fillText('Autonomous Race Intelligence', 188, 660);
      ctx.fillStyle = c.smoke;
      ctx.font = `500 38px ${timing}`;
      ctx.fillText(`${trackName} · a race driven and directed by AI`, 190, 730);
      ctx.globalAlpha = 1;
      panel(0, 880, 420 * ease, 14, c.red);
    },
    caption(h: Highlight, t: number) {
      // Slides in over the first 0.4 s of a highlight, out over the last 0.4 s.
      const inK = Math.min(1, (t - h.startT) / 0.4);
      const outK = Math.min(1, (h.endT - t) / 0.4);
      const k = Math.max(0, Math.min(inK, outK));
      if (k <= 0) return;
      const e = 1 - Math.pow(1 - k, 3);
      ctx.font = `700 44px ${display}`;
      const tw = ctx.measureText(h.title).width;
      const x = 90 - (1 - e) * (tw + 200);
      panel(x, 880, tw + 80, 84, c.asphalt);
      ctx.fillStyle = c.red;
      ctx.fillRect(x, 880, 10, 84);
      ctx.fillStyle = c.signal;
      ctx.fillText(h.title, x + 40, 937);
      const kind = h.kind === 'overtake' ? 'Overtake' : h.kind === 'contact' ? 'Contact' : h.kind === 'battle' ? 'Battle' : h.kind === 'pit' ? 'Pit stop' : h.kind === 'start' ? 'Lights out' : 'Chequered flag';
      ctx.font = `600 30px ${timing}`;
      const kw = ctx.measureText(kind).width;
      panel(x, 840, kw + 40, 40, c.red);
      ctx.fillStyle = c.asphalt;
      ctx.fillText(kind, x + 20, 870);
      wordmark(W - 330, 100, 44, c.asphalt);
    },
    end(k: number) {
      ctx.fillStyle = c.tarmac;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(1, k * 3);
      wordmark(180, 470, 150, c.asphalt);
      ctx.fillStyle = c.asphalt;
      ctx.font = `600 50px ${display}`;
      ctx.fillText('Drive it in your browser', 188, 580);
      ctx.fillStyle = c.red;
      ctx.font = `600 46px ${timing}`;
      ctx.fillText(SITE, 190, 650);
      ctx.fillStyle = c.smoke;
      ctx.font = `500 32px ${timing}`;
      ctx.fillText('Rendered frame by frame from the deterministic simulator. Open source.', 190, 760);
      ctx.globalAlpha = 1;
    },
    fade(alpha: number) {
      if (alpha <= 0) return;
      ctx.fillStyle = c.tarmac;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    },
  };
}

async function pickCodec(): Promise<{ config: VideoEncoderConfig; mux: 'avc' | 'vp9' }> {
  const base = { width: W, height: H, bitrate: 6_000_000, framerate: FPS };
  for (const [codec, mux] of [
    ['avc1.640028', 'avc'],
    ['avc1.4d0028', 'avc'],
    ['vp09.00.40.08', 'vp9'],
  ] as const) {
    const config: VideoEncoderConfig = { ...base, codec, ...(mux === 'avc' ? { avc: { format: 'avc' as const } } : {}) };
    const ok = await VideoEncoder.isConfigSupported(config).catch(() => null);
    if (ok?.supported) return { config, mux };
  }
  throw new Error('This browser cannot encode H.264 or VP9 with WebCodecs.');
}

/**
 * Dev only: renders a cinematic film of an AI-driven race, frame by frame on the High preset at
 * 1920x1080, whatever the machine. The race is run headless first; the AI Director picks the
 * highlights and cuts; each frame steps the replay exactly 1/30 s, is drawn, captioned and
 * encoded (WebCodecs + mp4-muxer), then saved to renders/ by /api/dev/render.
 */
export function RenderClient() {
  const [track, setTrack] = useState<TrackId>('bahrain');
  const [time, setTime] = useState<TimeOfDay>('night');
  const [laps, setLaps] = useState(3);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [film, setFilm] = useState<Film | null>(null);
  const three = useRef<{ gl: THREE.WebGLRenderer; advance: (t: number, g?: boolean) => void; scene: THREE.Scene } | null>(null);
  const overlay = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useEffect(() => {
    (window as unknown as { __undercutRender?: () => Stage }).__undercutRender = () => stageRef.current;
  }, []);

  const start = useCallback(async (opts?: { track: TrackId; laps: number }) => {
    const t = opts?.track ?? track;
    const n = opts?.laps ?? laps;
    try {
      setStage({ kind: 'racing', lap: 1, of: n });
      const f = await raceForFilm(t, n, (lap) => setStage({ kind: 'racing', lap, of: n }));
      if (!f.reel.length) throw new Error('The Director found no highlights in that race.');
      setStage({ kind: 'loading' });
      f.session.setReplay(f.player);
      setFilm(f);
    } catch (e) {
      setStage({ kind: 'error', message: String((e as Error).message ?? e) });
    }
  }, [track, laps]);

  // Once the scene exists and the car model has loaded, render every frame.
  useEffect(() => {
    if (!film) return;
    let cancelled = false;
    (async () => {
      try {
        for (let i = 0; i < 1200 && !cancelled && !three.current; i++) await sleep(100);
        if (cancelled) return;
        if (!three.current) throw new Error('The 3D scene did not start.');
        for (let i = 0; i < 300 && !cancelled; i++) {
          let lods = 0;
          three.current?.scene.traverse((o) => {
            if ((o as THREE.LOD).isLOD) lods++;
          });
          if (lods >= film.session.teams.length) break;
          await sleep(100);
        }
        await document.fonts.ready;
        if (cancelled) return;
        const { gl, advance } = three.current!;
        const ctx = overlay.current!.getContext('2d')!;
        const paint = painter(ctx, film.session.track.data.name);
        const { config, mux } = await pickCodec();
        const target = new ArrayBufferTarget();
        const muxer = new Muxer({ target, video: { codec: mux, width: W, height: H, frameRate: FPS }, fastStart: 'in-memory' });
        let failure: unknown = null;
        const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) });
        encoder.configure(config);

        const reelS = film.reel.reduce((a, h) => a + (h.endT - h.startT), 0);
        const total = Math.round((TITLE_S + reelS + END_S) * FPS);
        const titleFrames = Math.round(TITLE_S * FPS);
        const reelFrames = Math.round(reelS * FPS);
        const began = performance.now();
        let clock = 0;
        advance(0, true); // settle the first shot
        for (let k = 0; k < total && !cancelled; k++) {
          if (failure) throw failure;
          const inReel = k >= titleFrames && k < titleFrames + reelFrames;
          if (inReel) {
            clock += 1 / FPS;
            advance(clock, true); // the scene steps the replay by exactly 1/FPS and draws
            ctx.drawImage(gl.domElement, 0, 0, W, H);
            const p = film.player;
            const h = p.highlight;
            if (h) paint.caption(h, p.t);
            // Dip to black around each highlight's first and last frames.
            if (h) paint.fade(Math.max(1 - (p.t - h.startT) / FADE_S, 1 - (h.endT - p.t) / FADE_S));
          } else if (k < titleFrames) {
            paint.title(k / titleFrames);
            paint.fade(1 - (titleFrames - k) / (FADE_S * FPS));
          } else {
            const e = (k - titleFrames - reelFrames) / (END_S * FPS);
            paint.end(e);
          }
          const frame = new VideoFrame(overlay.current!, { timestamp: Math.round((k * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
          encoder.encode(frame, { keyFrame: k % (FPS * 2) === 0 });
          frame.close();
          while (encoder.encodeQueueSize > 4) await sleep(1);
          if (k % 5 === 0) {
            setStage({ kind: 'rendering', frame: k, frames: total, msPerFrame: (performance.now() - began) / (k + 1) });
            await sleep(0);
          }
        }
        if (cancelled) return;
        await encoder.flush();
        muxer.finalize();
        setStage({ kind: 'saving' });
        const name = `undercut-${film.session.trackId}-${time}`;
        const res = await fetch(`/api/dev/render?name=${name}`, { method: 'POST', body: target.buffer });
        const saved = (await res.json()) as { file?: string; bytes?: number; error?: string };
        if (!res.ok || !saved.file) throw new Error(saved.error ?? `save failed (${res.status})`);
        setStage({ kind: 'done', file: saved.file, bytes: saved.bytes ?? 0, seconds: total / FPS, codec: config.codec });
      } catch (e) {
        if (!cancelled) setStage({ kind: 'error', message: String((e as Error)?.message ?? e) });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per film: progress updates must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [film]);

  // ?track=&time=&laps= preset the form; ?auto also starts straight away (for scripted runs).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t: TrackId = q.get('track') === 'monza' ? 'monza' : 'bahrain';
    const d = q.get('time');
    const l = Number(q.get('laps'));
    const n = l >= 1 && l <= 15 ? l : 3;
    if (q.get('track')) setTrack(t);
    if (d === 'day' || d === 'golden' || d === 'night') setTime(d);
    if (q.get('laps')) setLaps(n);
    if (q.has('auto')) void start({ track: t, laps: n });
    // once, on load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busy = stage.kind === 'racing' || stage.kind === 'loading' || stage.kind === 'rendering' || stage.kind === 'saving';

  return (
    <main className="carbon min-h-screen p-6">
      <h1 className="display text-4xl">Cinematic renderer</h1>
      <p className="mt-1 max-w-3xl text-[15px] leading-snug">
        Races an AI-driven race headless, lets the AI Director pick the highlights, then renders each frame on the High preset at 1920 × 1080 and encodes an MP4 in this browser. Saved to <code className="font-mono">renders/</code>.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-4 font-timing">
        <label className="flex flex-col text-sm">
          Circuit
          <select className="bg-asphalt px-2 py-1" value={track} disabled={busy} onChange={(e) => setTrack(e.target.value as TrackId)}>
            <option value="bahrain">Bahrain</option>
            <option value="monza">Italy</option>
          </select>
        </label>
        <label className="flex flex-col text-sm">
          Time of day
          <select className="bg-asphalt px-2 py-1" value={time} disabled={busy} onChange={(e) => setTime(e.target.value as TimeOfDay)}>
            <option value="day">Day</option>
            <option value="golden">Golden hour</option>
            <option value="night">Night</option>
          </select>
        </label>
        <label className="flex flex-col text-sm">
          Laps
          <input className="w-20 bg-asphalt px-2 py-1" type="number" min={1} max={15} value={laps} disabled={busy} onChange={(e) => setLaps(Number(e.target.value))} />
        </label>
        <button type="button" disabled={busy} onClick={() => void start()} className="speed-cut bg-red py-2 pl-4 pr-8 text-base font-semibold text-asphalt disabled:opacity-50">
          Render the film
        </button>
      </div>
      <p className="tabular mt-3 font-mono text-sm" aria-live="polite">
        {stage.kind === 'idle' && 'Ready.'}
        {stage.kind === 'racing' && `Racing headless: lap ${stage.lap} of ${stage.of}`}
        {stage.kind === 'loading' && 'Loading the scene…'}
        {stage.kind === 'rendering' &&
          `Frame ${stage.frame} of ${stage.frames} · ${stage.msPerFrame.toFixed(0)} ms a frame · about ${Math.ceil(((stage.frames - stage.frame) * stage.msPerFrame) / 60000)} min left`}
        {stage.kind === 'saving' && 'Saving…'}
        {stage.kind === 'done' && `Saved ${stage.file} (${(stage.bytes / 1e6).toFixed(1)} MB, ${stage.seconds.toFixed(0)} s, ${stage.codec})`}
        {stage.kind === 'error' && `Failed: ${stage.message}`}
      </p>
      {film && (
        <ul className="mt-2 font-timing text-sm">
          {film.reel.map((h) => (
            <li key={h.startT}>
              {h.title} <span className="text-smoke">({Math.round(h.endT - h.startT)} s)</span>
            </li>
          ))}
        </ul>
      )}
      <canvas ref={overlay} width={W} height={H} className="mt-4 w-full max-w-[960px] bg-tarmac" />
      {film && (
        // The 3D view renders off to the side at full size; the preview above shows the composited frame.
        <div aria-hidden className="pointer-events-none fixed left-[-10000px] top-0" style={{ width: W, height: H }}>
          <DriveScene
            session={film.session}
            quality="high"
            time={time}
            frameloop="never"
            onCreated={(s) => {
              three.current = s;
            }}
          />
        </div>
      )}
    </main>
  );
}
