import type { LapTrace } from './corners';

interface CarLike {
  pos: { index: number };
  state: { vx: number; throttle: number; brake: number };
  timing: { lap: number; lastLapTime: number | null; currentLapValid: boolean };
  pit: unknown;
}

/** Share of the lap's points that must have been seen for the trace to be used. */
const MIN_COVERAGE = 0.9;

/**
 * Records the player's own telemetry against the centreline, one lap at a time. sample()
 * after every sim step; it returns the finished lap when the car crosses the line.
 */
export class LapRecorder {
  private t: Float32Array;
  private speed: Float32Array;
  private throttle: Float32Array;
  private brake: Float32Array;
  private seen: Uint8Array;
  private lap = -1;
  private start = 0;
  private pitted = false;

  constructor(
    private readonly n: number,
    private readonly step: number,
  ) {
    this.t = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.throttle = new Float32Array(n);
    this.brake = new Float32Array(n);
    this.seen = new Uint8Array(n);
  }

  sample(car: CarLike, time: number): LapTrace | null {
    let done: LapTrace | null = null;
    if (car.timing.lap !== this.lap) {
      if (this.lap >= 1 && car.timing.lap === this.lap + 1 && car.timing.lastLapTime !== null) done = this.finish(car.timing.lastLapTime, this.lastValid);
      this.lap = car.timing.lap;
      this.start = time;
      this.pitted = false;
      this.seen.fill(0);
    }
    if (car.pit) this.pitted = true;
    this.lastValid = car.timing.currentLapValid;
    const i = car.pos.index;
    if (i >= 0 && i < this.n) {
      // Keep the first pass over a point (a spin can bring the car back over it).
      if (!this.seen[i]) {
        this.seen[i] = 1;
        this.t[i] = time - this.start;
        this.speed[i] = car.state.vx;
        this.throttle[i] = car.state.throttle;
        this.brake[i] = car.state.brake;
      }
    }
    return done;
  }

  private lastValid = true;

  private finish(timeS: number, valid: boolean): LapTrace | null {
    let count = 0;
    for (let i = 0; i < this.n; i++) count += this.seen[i]!;
    if (count < this.n * MIN_COVERAGE) return null;
    // Fill points stepped over in one sim tick from the previous point.
    const t = this.t.slice();
    const speed = this.speed.slice();
    const throttle = this.throttle.slice();
    const brake = this.brake.slice();
    const first = this.seen.indexOf(1);
    for (let k = 1; k <= this.n; k++) {
      const i = (first + k) % this.n;
      if (this.seen[i]) continue;
      const p = (i - 1 + this.n) % this.n;
      t[i] = t[p]!;
      speed[i] = speed[p]!;
      throttle[i] = throttle[p]!;
      brake[i] = brake[p]!;
    }
    return { lap: this.lap, timeS, valid: valid && !this.pitted, step: this.step, t, speed, throttle, brake };
  }
}
