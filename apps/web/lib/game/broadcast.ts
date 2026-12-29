/**
 * Broadcast timing derived from the race each frame, outside the sim:
 * - Mini-sectors: the lap split into equal slices; each slice the player completes lights up
 *   purple (fastest by anyone), green (personal best) or yellow (slower).
 * - Battle: the gap to the car directly ahead or behind when it is under a second, and how fast
 *   it is closing, in seconds per lap.
 */

export type MiniState = 'overall' | 'personal' | 'slower' | 'idle';

export interface MiniCar {
  id: number;
  /** Distance round the lap (m). */
  s: number;
  /** Laps started; 0 on the grid. */
  lap: number;
  finished: boolean;
}

export class MiniSectors {
  readonly count: number;
  private readonly len: number;
  private last: number[] = [];
  private entry: number[] = [];
  private overall: number[];
  private personal: number[];
  readonly states: MiniState[];

  constructor(
    private readonly lengthM: number,
    count = 24,
    private readonly player = 0,
  ) {
    this.count = count;
    this.len = lengthM / count;
    this.overall = Array(count).fill(Infinity);
    this.personal = Array(count).fill(Infinity);
    this.states = Array(count).fill('idle');
  }

  /** Feed every car after a sim step. Returns true when the player's strip changed. */
  update(cars: readonly MiniCar[], time: number): boolean {
    let changed = false;
    for (const c of cars) {
      const idx = Math.min(this.count - 1, Math.floor(c.s / this.len));
      const prev = this.last[c.id];
      this.last[c.id] = idx;
      if (prev === undefined || c.lap === 0 || c.finished) {
        this.entry[c.id] = time;
        continue;
      }
      if (idx === prev) continue;
      // Only a step forward by one slice (or the wrap at the line) counts as a clean crossing.
      const forward = idx === (prev + 1) % this.count;
      const entry = this.entry[c.id]!;
      this.entry[c.id] = time;
      if (!forward) continue;
      const t = time - entry;
      const slice = prev;
      const isPlayer = c.id === this.player;
      if (isPlayer && idx === 0) {
        // New lap: the strip clears, apart from the slice that just finished.
        for (let i = 0; i < this.count; i++) this.states[i] = 'idle';
      }
      if (t < this.overall[slice]!) {
        this.overall[slice] = t;
        if (isPlayer) this.personal[slice] = t;
        if (isPlayer) this.states[slice] = 'overall';
      } else if (isPlayer) {
        if (t < this.personal[slice]!) {
          this.personal[slice] = t;
          this.states[slice] = 'personal';
        } else {
          this.states[slice] = 'slower';
        }
      }
      if (isPlayer) changed = true;
    }
    return changed;
  }
}

export interface BattleSide {
  id: number;
  position: number;
  gap: number;
  /** Positive when the gap is shrinking (s per lap). */
  closing: number;
}

export interface Battle {
  ahead: BattleSide | null;
  behind: BattleSide | null;
}

/** Tracks the player's gap to the cars either side, smoothed, and how fast each is changing. */
export class BattleTracker {
  private hist = new Map<number, { gap: number; time: number; rate: number }>();

  constructor(private readonly lapTimeS: number) {}

  update(
    ahead: { id: number; position: number; gap: number } | null,
    behind: { id: number; position: number; gap: number } | null,
    time: number,
  ): Battle {
    return { ahead: this.side(ahead, time), behind: this.side(behind, time) };
  }

  private side(car: { id: number; position: number; gap: number } | null, time: number): BattleSide | null {
    if (!car) return null;
    const h = this.hist.get(car.id);
    let rate = 0;
    if (h && time - h.time >= 0.5) {
      const raw = ((h.gap - car.gap) / (time - h.time)) * this.lapTimeS;
      rate = h.rate + (raw - h.rate) * 0.3;
      this.hist.set(car.id, { gap: car.gap, time, rate });
    } else if (h) {
      rate = h.rate;
    } else {
      this.hist.set(car.id, { gap: car.gap, time, rate: 0 });
    }
    return { id: car.id, position: car.position, gap: car.gap, closing: rate };
  }
}
