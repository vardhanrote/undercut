import { TRACKS, type TrackId } from '@undercut/data';
import { NO_INPUT, Race, SIM_DT, Track, speedOf, type CarState, type Controls, type SimEvent } from '@undercut/sim';
import { KeyboardInput } from './input';

export type Phase = 'ready' | 'lights' | 'racing';
export type SectorState = 'overall' | 'personal' | 'slower' | 'live' | 'idle';

export interface Toast {
  id: number;
  kind: 'warning' | 'info' | 'best';
  text: string;
}

export interface HudSnapshot {
  phase: Phase;
  lightsOn: number;
  speedKph: number;
  gear: number;
  rpm: number;
  rpmFrac: number;
  throttle: number;
  brake: number;
  drsOpen: boolean;
  drsZone: boolean;
  lap: number;
  currentLapTime: number;
  lastLapTime: number | null;
  bestLapTime: number | null;
  sectors: { time: number | null; state: SectorState }[];
  lapValid: boolean;
  trackLimitStrikes: number;
  s: number;
  gLat: number;
  gLong: number;
  toasts: Toast[];
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  heading: number;
  wheelAngle: number;
  speed: number;
}

const LIGHT_INTERVAL = 0.9;
const HUD_HZ = 15;

function lerpAngle(a: number, b: number, t: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

/**
 * One drive session in the browser: owns the deterministic Race, feeds it keyboard input
 * at a fixed 120 Hz, runs the start-light sequence, and publishes a HUD snapshot ~15x/s.
 */
export class DriveSession {
  readonly track: Track;
  readonly race: Race;
  readonly input = new KeyboardInput();
  phase: Phase = 'ready';
  /** Set when the camera should jump instead of easing (car reset, debug stepping). */
  cameraCut = false;
  /** Dev/testing only: when set, replaces keyboard input (e.g. an AutoDriver autopilot). */
  controlOverride: (() => Controls) | null = null;
  private lightsClock = 0;
  private lightsOutAt = 0;
  private acc = 0;
  private prev: Pick<CarState, 'x' | 'y' | 'z' | 'heading'>;
  private hudClock = 0;
  private listeners = new Set<() => void>();
  private snapshot: HudSnapshot;
  private sectorStates: SectorState[] = ['idle', 'idle', 'idle'];
  private sectorTimes: (number | null)[] = [null, null, null];
  private toasts: Toast[] = [];
  private toastId = 0;

  constructor(readonly trackId: TrackId) {
    this.track = new Track(TRACKS[trackId]);
    this.race = new Race(this.track, { seed: 1, carCount: 1 });
    const s = this.car.state;
    this.prev = { x: s.x, y: s.y, z: s.z, heading: s.heading };
    this.snapshot = this.buildSnapshot();
    this.input.onFirstInput = () => this.startLights();
    this.input.onKey = (code) => {
      if (code === 'KeyR' && this.phase === 'racing') this.resetToTrack();
    };
  }

  get car() {
    return this.race.cars[0]!;
  }

  attach() {
    this.input.attach();
  }

  detach() {
    this.input.detach();
  }

  startLights() {
    if (this.phase !== 'ready') return;
    this.phase = 'lights';
    this.lightsClock = 0;
    // Random hold after the fifth light, as in a real start (UI-side randomness, not sim).
    this.lightsOutAt = 5 * LIGHT_INTERVAL + 0.4 + Math.random() * 1.2;
    this.publish(true);
  }

  private resetToTrack() {
    const st = this.car.state;
    const p = this.track.pointAt(this.car.pos.s, 0);
    Object.assign(st, { x: p.x, y: p.y, z: p.z, heading: p.heading, vx: 0, vy: 0, yawRate: 0, steer: 0 });
    this.car.pos = this.track.project(p.x, p.y, this.car.pos.index);
    this.car.timing.currentLapValid = false;
    this.prev = { x: st.x, y: st.y, z: st.z, heading: st.heading };
    this.cameraCut = true;
    this.pushToast('info', 'Car reset to the track. This lap will not count.');
  }

  /** Advance by real elapsed time (seconds). */
  update(dt: number) {
    const frame = Math.min(dt, 0.1); // a stalled tab must not fast-forward the race
    if (this.phase === 'lights') {
      this.lightsClock += frame;
      if (this.lightsClock >= this.lightsOutAt) {
        this.phase = 'racing';
        this.acc = 0;
        this.publish(true);
      }
    }
    this.acc += frame;
    while (this.acc >= SIM_DT) {
      const s = this.car.state;
      this.prev = { x: s.x, y: s.y, z: s.z, heading: s.heading };
      const sampled = this.controlOverride ? this.controlOverride() : this.input.sample(SIM_DT);
      const controls: Controls = this.phase === 'racing' ? sampled : { ...NO_INPUT, brake: 1 };
      this.race.step([controls]);
      for (const e of this.race.events) this.onEvent(e);
      this.acc -= SIM_DT;
    }
    this.hudClock += frame;
    if (this.hudClock >= 1 / HUD_HZ) {
      this.hudClock = 0;
      this.publish();
    }
  }

  /** Car pose interpolated between the last two sim steps, for smooth rendering. */
  pose(): Pose {
    const s = this.car.state;
    const t = this.acc / SIM_DT;
    return {
      x: this.prev.x + (s.x - this.prev.x) * t,
      y: this.prev.y + (s.y - this.prev.y) * t,
      z: this.prev.z + (s.z - this.prev.z) * t,
      heading: lerpAngle(this.prev.heading, s.heading, t),
      wheelAngle: s.wheelAngle,
      speed: speedOf(s),
    };
  }

  private onEvent(e: SimEvent) {
    if (e.type === 'sector') {
      if (e.sector === 0) {
        this.sectorTimes = [null, null, null];
        this.sectorStates = ['idle', 'idle', 'idle'];
      }
      this.sectorTimes[e.sector] = e.time;
      this.sectorStates[e.sector] = e.overallBest ? 'overall' : e.personalBest ? 'personal' : 'slower';
    } else if (e.type === 'lap') {
      if (e.valid && e.personalBest) this.pushToast('best', `Fastest lap ${fmt(e.time)}`);
    } else if (e.type === 'trackLimits') {
      this.pushToast('warning', `Track limits at ${cornerNear(this.track, e.s)}. Lap time deleted.`);
    } else if (e.type === 'recovered') {
      this.pushToast('info', 'Car returned to the track. This lap will not count.');
    }
  }

  private pushToast(kind: Toast['kind'], text: string) {
    const toast = { id: ++this.toastId, kind, text };
    this.toasts = [...this.toasts.slice(-2), toast];
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== toast.id);
      this.publish(true);
    }, 3500);
    this.publish(true);
  }

  private buildSnapshot(): HudSnapshot {
    const car = this.car;
    const st = car.state;
    const tm = car.timing;
    const p = car.params;
    const sectors = this.sectorStates.map((state, i) => ({
      time: this.sectorTimes[i] ?? null,
      state: tm.lap > 0 && i === tm.sector && state === 'idle' ? ('live' as const) : state,
    }));
    return {
      phase: this.phase,
      lightsOn: this.phase === 'lights' ? Math.min(5, Math.floor(this.lightsClock / LIGHT_INTERVAL) + 1) : 0,
      speedKph: speedOf(st) * 3.6,
      gear: st.gear,
      rpm: st.rpm,
      rpmFrac: (st.rpm - p.idleRpm) / (p.revLimit - p.idleRpm),
      throttle: st.throttle,
      brake: st.brake,
      drsOpen: st.drsOpen,
      drsZone: this.track.data.drsZones.some((z) => this.track.inRange(car.pos.s, z.start, z.end)),
      lap: tm.lap,
      currentLapTime: tm.lap > 0 ? this.race.time - tm.lapStartTime : 0,
      lastLapTime: tm.lastLapTime,
      bestLapTime: tm.bestLapTime,
      sectors,
      lapValid: tm.currentLapValid,
      trackLimitStrikes: tm.trackLimitStrikes,
      s: car.pos.s,
      gLat: st.accelLat / 9.81,
      gLong: st.accelLong / 9.81,
      toasts: this.toasts,
    };
  }

  private publish(force = false) {
    if (!force && this.listeners.size === 0) return;
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((l) => l());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;
}

function fmt(t: number) {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(3).padStart(6, '0')}`;
}

function cornerNear(track: Track, s: number) {
  let best = track.data.corners[0];
  let bestD = Infinity;
  for (const c of track.data.corners) {
    let d = Math.abs(c.s - s);
    d = Math.min(d, track.length - d);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best ? `Turn ${best.number}${best.letter}` : 'the track edge';
}
