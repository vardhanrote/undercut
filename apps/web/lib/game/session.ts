import { TEAMS, TRACKS, type Team, type TrackId } from '@undercut/data';
import {
  ENERGY,
  NO_INPUT,
  Race,
  RivalDriver,
  SIM_DT,
  Track,
  speedOf,
  type CarState,
  type Compound,
  type Controls,
  type EnergyMode,
  type SimCar,
  type SimEvent,
} from '@undercut/sim';
import { KeyboardInput } from './input';

export type Phase = 'ready' | 'lights' | 'racing' | 'finished';
export type SectorState = 'overall' | 'personal' | 'slower' | 'live' | 'idle';

export interface Toast {
  id: number;
  kind: 'warning' | 'info' | 'best';
  text: string;
}

export interface Standing {
  id: number;
  position: number;
  code: string;
  colour: string;
  /** "Lap 2/5" for the leader, "+1.234", "+1 lap", or the finish status. */
  gap: string;
  compound: Compound;
  isPlayer: boolean;
  finished: boolean;
}

export interface ResultRow {
  position: number;
  code: string;
  team: string;
  colour: string;
  isPlayer: boolean;
  /** Race time for the winner, gap for the rest. */
  time: string;
  bestLap: number | null;
}

export interface HudSnapshot {
  phase: Phase;
  position: number;
  carCount: number;
  totalLaps: number;
  standings: Standing[];
  results: ResultRow[] | null;
  energy: { store: number; mode: EnergyMode; overtake: boolean; overtakeReady: boolean; deploying: boolean; harvesting: boolean };
  tyre: { compound: Compound; wear: number };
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
  brake: number;
  drsOpen: boolean;
}

const LIGHT_INTERVAL = 0.9;
const HUD_HZ = 15;
export const RACE_LAPS = 5;
/** Player (car 0) starts sixth; the AI line up by pace, as if after qualifying. */
const GRID = [1, 2, 3, 4, 5, 0, 6, 7];
const COMPOUNDS: Compound[] = ['medium', 'medium', 'soft', 'hard', 'medium', 'soft', 'medium', 'hard'];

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
  readonly teams: readonly Team[] = TEAMS;
  readonly totalLaps: number;
  private readonly rivals: (RivalDriver | null)[];
  private lightsClock = 0;
  private lightsOutAt = 0;
  /** Sim time at lights out. */
  private startTime = 0;
  private acc = 0;
  private prev: Pick<CarState, 'x' | 'y' | 'z' | 'heading'>[];
  private hudClock = 0;
  private listeners = new Set<() => void>();
  private snapshot: HudSnapshot;
  private sectorStates: SectorState[] = ['idle', 'idle', 'idle'];
  private sectorTimes: (number | null)[] = [null, null, null];
  private toasts: Toast[] = [];
  private toastId = 0;

  constructor(readonly trackId: TrackId) {
    this.track = new Track(TRACKS[trackId]);
    this.totalLaps = RACE_LAPS;
    this.race = new Race(this.track, {
      seed: 1,
      carCount: TEAMS.length,
      laps: RACE_LAPS,
      grid: GRID,
      compounds: COMPOUNDS,
      wearScale: 15 / RACE_LAPS, // about half a medium's life over the race
    });
    this.rivals = this.race.cars.map((c) => (c.id === 0 ? null : new RivalDriver(this.track, c.params, { pace: TEAMS[c.id]!.pace })));
    this.prev = this.race.cars.map(({ state: s }) => ({ x: s.x, y: s.y, z: s.z, heading: s.heading }));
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
    this.prev[0] = { x: st.x, y: st.y, z: st.z, heading: st.heading };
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
        this.startTime = this.race.time;
        this.acc = 0;
        this.publish(true);
      }
    }
    this.acc += frame;
    const go = this.phase === 'racing' || this.phase === 'finished';
    const held: Controls = { ...NO_INPUT, brake: 1 };
    while (this.acc >= SIM_DT) {
      for (const c of this.race.cars) {
        const s = c.state;
        this.prev[c.id] = { x: s.x, y: s.y, z: s.z, heading: s.heading };
      }
      const sampled = this.controlOverride ? this.controlOverride() : this.input.sample(SIM_DT);
      const inputs = this.race.cars.map((c) => {
        if (!go) return held;
        const rival = this.rivals[c.id];
        return rival ? rival.control(c, this.race) : sampled;
      });
      this.race.step(inputs);
      for (const e of this.race.events) this.onEvent(e);
      this.acc -= SIM_DT;
    }
    this.hudClock += frame;
    if (this.hudClock >= 1 / HUD_HZ) {
      this.hudClock = 0;
      this.publish();
    }
  }

  /** A car's pose interpolated between the last two sim steps, for smooth rendering. */
  pose(id = 0): Pose {
    const s = this.race.cars[id]!.state;
    const prev = this.prev[id]!;
    const t = this.acc / SIM_DT;
    return {
      x: prev.x + (s.x - prev.x) * t,
      y: prev.y + (s.y - prev.y) * t,
      z: prev.z + (s.z - prev.z) * t,
      heading: lerpAngle(prev.heading, s.heading, t),
      wheelAngle: s.wheelAngle,
      speed: speedOf(s),
      brake: s.brake,
      drsOpen: s.drsOpen,
    };
  }

  private code(id: number) {
    return TEAMS[id]!.driver.code;
  }

  private onEvent(e: SimEvent) {
    if ('car' in e && e.car !== 0 && e.type !== 'overtake' && e.type !== 'chequered') return; // only the player's timing matters here
    if (e.type === 'overtake') {
      if (e.car === 0) this.pushToast('info', `Passed ${this.code(e.passed)}. Up to P${e.position}`);
      else if (e.passed === 0) this.pushToast('warning', `${this.code(e.car)} got past. Down to P${e.position + 1}`);
    } else if (e.type === 'contact') {
      if ((e.a === 0 || e.b === 0) && e.closingSpeed > 3) this.pushToast('warning', `Contact with ${this.code(e.a === 0 ? e.b : e.a)}`);
    } else if (e.type === 'chequered') {
      this.pushToast('info', `Chequered flag. ${this.code(e.car)} wins.`);
    } else if (e.type === 'finish') {
      this.phase = 'finished';
      this.publish(true);
    } else if (e.type === 'sector') {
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
    const race = this.race;
    const order = race.order();
    const leader = order[0]!;
    const standings: Standing[] = order.map((c) => ({
      id: c.id,
      position: c.position,
      code: this.code(c.id),
      colour: TEAMS[c.id]!.livery.primary,
      gap: this.gapText(c, leader),
      compound: c.tyres.compound,
      isPlayer: c.id === 0,
      finished: c.finished,
    }));
    const e = car.energy;
    return {
      phase: this.phase,
      position: car.position,
      carCount: race.cars.length,
      totalLaps: this.totalLaps,
      standings,
      results: this.phase === 'finished' ? this.results() : null,
      energy: {
        store: e.storeJ / ENERGY.storeJ,
        mode: e.mode,
        overtake: e.overtake,
        overtakeReady: race.overtakeAllowed(car),
        deploying: e.deployW > 1000,
        harvesting: e.harvestW > 1000,
      },
      tyre: { compound: car.tyres.compound, wear: car.tyres.wear },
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

  private gapText(c: SimCar, leader: SimCar): string {
    if (c === leader) return c.finished ? 'Winner' : `Lap ${Math.max(1, Math.min(this.totalLaps, c.timing.lap))}/${this.totalLaps}`;
    if (leader.timing.lap === 0) return ''; // still on the grid
    const lapsDown = Math.floor((leader.distance - c.distance) / this.track.length);
    if (lapsDown >= 1 && !c.finished) return `+${lapsDown} lap${lapsDown > 1 ? 's' : ''}`;
    if (c.finished && leader.finishTime !== null && c.finishTime !== null) return `+${(c.finishTime - leader.finishTime).toFixed(3)}`;
    return c.gapToLeader === null ? '' : `+${c.gapToLeader.toFixed(3)}`;
  }

  private results(): ResultRow[] {
    const race = this.race;
    const winner = race.cars[race.classification[0]!]!;
    return race.order().map((c, i) => {
      const team = TEAMS[c.id]!;
      let time = 'Running';
      if (c.finished && c.finishTime !== null) {
        const lapsDown = c.timing.lap - 1 < this.totalLaps ? this.totalLaps - (c.timing.lap - 1) : 0;
        time = c === winner ? fmt(c.finishTime - this.startTime) : lapsDown > 0 ? `+${lapsDown} lap${lapsDown > 1 ? 's' : ''}` : `+${(c.finishTime - winner.finishTime!).toFixed(3)}`;
      }
      return {
        position: i + 1,
        code: team.driver.code,
        team: team.name,
        colour: team.livery.primary,
        isPlayer: c.id === 0,
        time,
        bestLap: c.timing.bestLapTime,
      };
    });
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
