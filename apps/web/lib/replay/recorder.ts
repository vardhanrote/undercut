import { speedOf, type Race } from '@undercut/sim';

/** Values stored per car per frame: x, y, z, heading, speed, brake, distance. */
export const STRIDE = 7;
export const REPLAY_HZ = 10;
const CHUNK = 1024;

export type ReplayEvent =
  | { type: 'overtake'; t: number; car: number; passed: number; position: number }
  | { type: 'contact'; t: number; a: number; b: number; closingSpeed: number }
  | { type: 'pitIn'; t: number; car: number }
  | { type: 'trackLimits'; t: number; car: number }
  | { type: 'fastestLap'; t: number; car: number; time: number }
  | { type: 'finish'; t: number; car: number; position: number };

/** A recorded race: frames at 10 Hz for every car, plus what happened. */
export interface Replay {
  carCount: number;
  /** Seconds since lights out, per frame. */
  times: Float32Array;
  /** frames x carCount x STRIDE. */
  data: Float32Array;
  frames: number;
  events: ReplayEvent[];
}

/**
 * Records the race for the debrief, outside the sim (reads only). sample() after every sim step:
 * events are kept every step, positions 10 times a second. About 4 MB for a 15-lap race.
 */
export class ReplayRecorder {
  private chunks: Float32Array[] = [];
  private times: number[] = [];
  private next = 0;
  readonly events: ReplayEvent[] = [];

  constructor(
    readonly carCount: number,
    /** Position samples a second (the cinematic renderer records at 60). */
    readonly hz = REPLAY_HZ,
  ) {}

  sample(race: Race, t: number) {
    for (const e of race.events) {
      if (e.type === 'overtake') this.events.push({ type: 'overtake', t, car: e.car, passed: e.passed, position: e.position });
      else if (e.type === 'contact' && e.closingSpeed > 2) this.events.push({ type: 'contact', t, a: e.a, b: e.b, closingSpeed: e.closingSpeed });
      else if (e.type === 'pitIn') this.events.push({ type: 'pitIn', t, car: e.car });
      else if (e.type === 'trackLimits') this.events.push({ type: 'trackLimits', t, car: e.car });
      else if (e.type === 'lap' && e.valid && e.overallBest && e.lap > 1) this.events.push({ type: 'fastestLap', t, car: e.car, time: e.time });
      else if (e.type === 'finish') this.events.push({ type: 'finish', t, car: e.car, position: e.position });
    }
    if (t < this.next) return;
    // A fixed grid (sim steps don't land exactly on it); resync after a gap.
    this.next = this.next + 1 / this.hz < t ? t + 1 / this.hz : this.next + 1 / this.hz;
    const f = this.times.length;
    const per = this.carCount * STRIDE;
    if (f % CHUNK === 0) this.chunks.push(new Float32Array(CHUNK * per));
    const chunk = this.chunks[this.chunks.length - 1]!;
    let o = (f % CHUNK) * per;
    for (const c of race.cars) {
      const s = c.state;
      chunk[o++] = s.x;
      chunk[o++] = s.y;
      chunk[o++] = s.z;
      chunk[o++] = s.heading;
      chunk[o++] = speedOf(s);
      chunk[o++] = s.brake;
      chunk[o++] = c.distance;
    }
    this.times.push(t);
  }

  get frames() {
    return this.times.length;
  }

  /** The recording so far, as one block. */
  build(): Replay {
    const per = this.carCount * STRIDE;
    const frames = this.times.length;
    const data = new Float32Array(frames * per);
    this.chunks.forEach((c, i) => data.set(c.subarray(0, Math.min(CHUNK, frames - i * CHUNK) * per), i * CHUNK * per));
    return { carCount: this.carCount, times: Float32Array.from(this.times), data, frames, events: [...this.events] };
  }
}
