/**
 * Collects the evidence the Steward rules on, while the race runs (reads the race only, like the
 * replay recorder: the stewards' "TV feed", not an agent input during the race). It keeps the
 * last 2 s of each car's lateral position and track-limits state at 10 Hz, opens a case when the
 * player is in contact or reaches 3 track-limit strikes, and closes a contact case 5 s later
 * with its consequences (positions lost, speed lost, pushed off).
 */
import { speedOf, type Race, type SimEvent, type Track } from '@undercut/sim';
import type { CarAtIncident, ContactIncident, Incident } from './types';

const HZ = 10;
const HISTORY = 2 * HZ;
/** Same box as the sim's contact model. */
const CAR_LENGTH = 5.4;
const CAR_WIDTH = 1.95;
/** Below this (m/s) contact is a brush, not a case. */
const MIN_CLOSING = 3;
const AFTER_S = 5;
const LOSS_WINDOW_S = 3;
const MAX_CASES = 6;

interface Frame {
  d: number;
  off: boolean;
}

interface Open {
  incident: ContactIncident;
  ids: [front: number, rear: number];
  closeAt: number;
  /** How far below the reference speed each car was at contact, and the most since (m/s). */
  deficit0: [number, number];
  maxDeficit: [number, number];
  offAfter: [boolean, boolean];
}

function cornerNear(track: Track, s: number): string | null {
  let best: string | null = null;
  let bestD = 150;
  for (const c of track.data.corners) {
    let d = Math.abs(c.s - s);
    d = Math.min(d, track.length - d);
    if (d < bestD) {
      bestD = d;
      best = `Turn ${c.number}${c.letter}`;
    }
  }
  return best;
}

export class StewardWitness {
  private hist: Frame[][];
  private next = 0;
  private seq = 0;
  private open: Open[] = [];
  private lastContactT = new Map<number, number>();
  readonly cases: Incident[] = [];

  constructor(
    private readonly race: Race,
    private readonly track: Track,
    private readonly codes: string[],
    /** The car's limit speed (m/s) at a distance along the lap: speed lost is measured against it, so braking for a corner doesn't count. */
    private readonly refSpeed: (s: number) => number,
    private readonly player = 0,
  ) {
    this.hist = race.cars.map(() => []);
  }

  /** Call after every sim step, with that step's events. */
  sample(t: number, events: readonly SimEvent[]) {
    const cars = this.race.cars;
    if (t >= this.next) {
      this.next = t + 1 / HZ;
      cars.forEach((c, i) => {
        const h = this.hist[i]!;
        h.push({ d: c.pos.d, off: c.beyondLimits });
        if (h.length > HISTORY) h.shift();
      });
    }
    // The race is over for the stewards once the player takes the flag.
    const live = !cars[this.player]!.finished;
    for (const e of live ? events : []) {
      if (e.type === 'contact' && (e.a === this.player || e.b === this.player)) {
        const other = e.a === this.player ? e.b : e.a;
        this.lastContactT.set(other, t);
        // One case per touch: the sim reports each new overlap once, but a scrape can re-trigger.
        if (e.closingSpeed >= MIN_CLOSING && !this.open.some((o) => o.ids.includes(other)) && this.cases.length + this.open.length < MAX_CASES) this.openContact(e.a, e.b, e.closingSpeed, t);
      } else if (e.type === 'trackLimits' && e.car === this.player && e.strikes >= 3 && this.cases.length + this.open.length < MAX_CASES) {
        const recent = [...this.lastContactT.values()].some((ct) => t - ct < 2);
        this.cases.push({ kind: 'trackLimits', id: `t${++this.seq}`, lap: e.lap, timeS: round(t, 1), corner: cornerNear(this.track, e.s), code: this.codes[e.car]!, strike: e.strikes, forcedOff: recent });
      }
    }
    for (const o of [...this.open]) {
      o.ids.forEach((id, k) => {
        const c = cars[id]!;
        const since = t - (o.closeAt - AFTER_S);
        // Speed lost to the contact itself shows at once; later it's just braking for the corner.
        if (since <= LOSS_WINDOW_S) o.maxDeficit[k] = Math.max(o.maxDeficit[k]!, this.deficit(id));
        if (c.beyondLimits && since <= 3) o.offAfter[k] = true;
      });
      if (t >= o.closeAt) this.closeContact(o);
    }
  }

  private openContact(a: number, b: number, closing: number, t: number) {
    const cars = this.race.cars;
    const L = this.track.length;
    let ds = cars[b]!.pos.s - cars[a]!.pos.s;
    if (ds > L / 2) ds -= L;
    if (ds < -L / 2) ds += L;
    const [rear, front] = ds > 0 ? [a, b] : [b, a];
    const gap = Math.abs(ds);
    const dd = cars[front]!.pos.d - cars[rear]!.pos.d;
    const penA = CAR_LENGTH - gap;
    const penL = CAR_WIDTH - Math.abs(dd);
    const layout = penA / CAR_LENGTH < penL / CAR_WIDTH ? 'nose_to_tail' : 'side_by_side';
    const at = (id: number, towards: number): CarAtIncident => {
      const c = cars[id]!;
      const h = this.hist[id]!;
      const past = h.length > 5 ? h[h.length - 6]!.d : (h[0]?.d ?? c.pos.d);
      const side = Math.sign(cars[towards]!.pos.d - c.pos.d) || 1;
      return {
        code: this.codes[id]!,
        speedKph: round(speedOf(c.state) * 3.6, 0),
        movedTowardM: round((c.pos.d - past) * side, 2),
        offTrackBefore: h.some((f) => f.off) || c.beyondLimits,
        positionBefore: c.position,
        positionAfter: c.position,
        speedLossKph: 0,
        offTrackAfter: false,
      };
    };
    const incident: ContactIncident = {
      kind: 'contact',
      id: `c${++this.seq}`,
      lap: Math.max(1, cars[this.player]!.timing.lap),
      timeS: round(t, 1),
      corner: cornerNear(this.track, cars[front]!.pos.s),
      closingKph: round(closing * 3.6, 0),
      layout,
      gapAlongM: round(gap, 1),
      front: at(front, rear),
      rear: at(rear, front),
    };
    const d0: [number, number] = [this.deficit(front), this.deficit(rear)];
    this.open.push({ incident, ids: [front, rear], closeAt: t + AFTER_S, deficit0: d0, maxDeficit: [...d0], offAfter: [false, false] });
  }

  private deficit(id: number): number {
    const c = this.race.cars[id]!;
    return this.refSpeed(c.pos.s) - speedOf(c.state);
  }

  private closeContact(o: Open) {
    this.open.splice(this.open.indexOf(o), 1);
    const cars = this.race.cars;
    const [fc, rc] = [o.incident.front, o.incident.rear];
    [fc, rc].forEach((c, k) => {
      c.positionAfter = cars[o.ids[k]!]!.position;
      c.speedLossKph = round(Math.max(0, o.maxDeficit[k]! - o.deficit0[k]!) * 3.6, 0);
      c.offTrackAfter = o.offAfter[k]!;
    });
    this.cases.push(o.incident);
  }

  /** At the flag: close what's still open with what is known so far. */
  finish(): Incident[] {
    for (const o of [...this.open]) this.closeContact(o);
    return [...this.cases].sort((a, b) => a.timeS - b.timeS);
  }
}

function round(x: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
}
