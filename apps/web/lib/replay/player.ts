import type { Pose } from '@/lib/game/session';
import { shotsFor, frameAt, type Highlight, type Shot } from './director';
import { STRIDE, type Replay } from './recorder';

const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

/** Plays highlights back: poses interpolated from the 10 Hz recording, plus the Director's shots. */
export class ReplayPlayer {
  t: number;
  private shots: Shot[];
  private index = 0;
  /** Called when the reel ends (or the last highlight finishes). */
  onEnd: (() => void) | null = null;
  onChange: (() => void) | null = null;
  /** Set when the camera should cut instead of easing. */
  cut = true;

  constructor(
    readonly replay: Replay,
    readonly reel: Highlight[],
    start = 0,
  ) {
    this.index = start;
    this.t = reel[start]?.startT ?? 0;
    this.shots = reel[start] ? shotsFor(reel[start]) : [];
  }

  get highlight(): Highlight | null {
    return this.reel[this.index] ?? null;
  }

  get highlightIndex() {
    return this.index;
  }

  get shot(): Shot | null {
    return this.shots.find((s) => this.t >= s.startT && this.t < s.endT) ?? this.shots[this.shots.length - 1] ?? null;
  }

  jump(i: number) {
    if (!this.reel[i]) return;
    this.index = i;
    this.t = this.reel[i]!.startT;
    this.shots = shotsFor(this.reel[i]!);
    this.cut = true;
    this.onChange?.();
  }

  advance(dt: number) {
    const h = this.highlight;
    if (!h) return;
    const before = this.shot;
    this.t += dt;
    if (this.t >= h.endT) {
      if (this.index + 1 < this.reel.length) this.jump(this.index + 1);
      else {
        this.t = h.endT;
        this.onEnd?.();
      }
      return;
    }
    if (this.shot !== before) this.cut = true;
  }

  pose(id: number): Pose {
    const r = this.replay;
    const f = frameAt(r, this.t);
    const g = Math.min(r.frames - 1, f + 1);
    const span = r.times[g]! - r.times[f]!;
    const k = span > 0 ? Math.min(1, Math.max(0, (this.t - r.times[f]!) / span)) : 0;
    const a = (f * r.carCount + id) * STRIDE;
    const b = (g * r.carCount + id) * STRIDE;
    const d = r.data;
    const mix = (i: number) => d[a + i]! + (d[b + i]! - d[a + i]!) * k;
    return { x: mix(0), y: mix(1), z: mix(2), heading: lerpAngle(d[a + 3]!, d[b + 3]!, k), wheelAngle: 0, speed: mix(4), brake: mix(5), drsOpen: false };
  }
}
