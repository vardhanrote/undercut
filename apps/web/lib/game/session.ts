import { RaceWorld } from './world';
import { timedNotify } from '@/lib/perf/spans';
import { packWorld, type WorldSnapshot } from '@/lib/whatif/pack';
import { loadRaceSetup } from '@/lib/garage/saved';
import { PLAYER_TEAM_ID, TRACKS, buildField, type Team, type TrackId } from '@undercut/data';
import {
  COMPOUNDS,
  COMPOUND_IDS,
  ENERGY,
  LAP_GRIP_EXPONENT,
  tyreGrip,
  Race,
  RivalDriver,
  SIM_DT,
  Track,
  applySetup,
  buildSpeedProfile,
  speedOf,
  type CarState,
  type Setup,
  type Compound,
  type Controls,
  type EnergyMode,
  type SimCar,
  type SimEvent,
} from '@undercut/sim';
import { loadCameraMode, nextCameraMode, saveCameraMode, type CameraMode } from './camera';
import { BattleTracker, MiniSectors, type MiniState } from './broadcast';
import { KeyboardInput } from './input';
import { DEFAULT_LAPS, WEAR_SCALE } from './constants';
import { RivalPitWall, observedWearPerLap } from './pitwall';
import type { DriverQuestion, Incident } from '@/lib/tactical/triggers';
import type { LiveryCandidate } from '@/lib/vision/estimate';
import type { Perception } from '@/lib/vision/perception';
import { SensorScore } from '@/lib/vision/score';
import type { FieldCar, TacticalView } from '@/lib/tactical/view';
import { cornerDeltas, cornerZones, type CornerDelta, type CornerZone, type LapTrace } from '@/lib/coach/corners';
import { LapRecorder } from '@/lib/coach/recorder';
import { clearProfile, emptyProfile, loadProfile, saveProfile, tendencies, updateProfile, type DriverProfile } from '@/lib/coach/profile';
import { ReplayRecorder, type Replay } from '@/lib/replay/recorder';
import { StewardWitness } from '@/lib/steward/witness';
import type { ReplayPlayer } from '@/lib/replay/player';

/** One of the player's laps, as the coach and the debrief see it. */
export interface CoachedLap {
  lap: number;
  timeS: number;
  valid: boolean;
  corners: CornerDelta[];
}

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
  inPit: boolean;
  /** Set for about a second after the car gains or loses a place. */
  moved: 'up' | 'down' | null;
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

export interface BattleCard {
  ahead: BattleRow | null;
  behind: BattleRow | null;
}

export interface BattleRow {
  position: number;
  code: string;
  colour: string;
  gap: number;
  /** Positive when the gap is shrinking (s per lap). */
  closing: number;
}

export interface HudSnapshot {
  phase: Phase;
  position: number;
  carCount: number;
  totalLaps: number;
  standings: Standing[];
  results: ResultRow[] | null;
  energy: { store: number; mode: EnergyMode; overtake: boolean; overtakeReady: boolean; deploying: boolean; harvesting: boolean };
  tyre: { compound: Compound; wear: number; loadFront: number; loadRear: number; laps: number };
  miniSectors: MiniState[];
  battle: BattleCard | null;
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
  cameraMode: CameraMode;
  /** Seconds since lights out (0 before the start). */
  raceClock: number;
  pit: {
    /** Compound the player has asked for at the next pit entry (B cycles), or null. */
    request: Compound | null;
    /** Where the car is in the pit lane, or null on track. */
    phase: 'entry' | 'lane' | 'stop' | 'exit' | null;
    stops: number;
    /** No stop is possible any more (last lap or flag). */
    closed: boolean;
  };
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
/** AI pace on new mediums relative to the reference (pole) lap, measured at Monza. */
const AI_PACE_RATIO = 1.24;
/** The player (car 0) starts sixth; the AI line up by pace, as if after qualifying. */
const PLAYER_SLOT = 5;

function gridFor(teams: readonly Team[]): number[] {
  const ai = teams.map((t, id) => ({ id, pace: t.pace })).slice(1).sort((a, b) => b.pace - a.pace).map((x) => x.id);
  ai.splice(PLAYER_SLOT, 0, 0);
  return ai;
}
const START_COMPOUNDS: Compound[] = ['medium', 'medium', 'soft', 'hard', 'medium', 'soft', 'medium', 'hard'];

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
  /** Which camera the player is watching through (C cycles). UI state, not sim state. */
  cameraMode: CameraMode = loadCameraMode();
  /**
   * What the pit crew races on: the game's true state ('timing') or the vision pipeline
   * ('cameras', sensor mode). UI state, not sim state; only used while perception is running.
   */
  crewSees: 'timing' | 'cameras' = 'cameras';
  /** The perception layer, while the vision overlay is switched on. */
  perception: Perception | null = null;
  /** Scores sensor mode against the truth while perception runs. */
  sensorScore = new SensorScore();
  /** Key handlers for UI that lives outside the session (vision toggle, talk menu). */
  private uiKeys = new Set<(code: string) => void>();
  /** Dev/testing only: when set, replaces keyboard input (e.g. an AutoDriver autopilot). */
  controlOverride: (() => Controls) | null = null;
  /** The field, player first (car id = index). */
  readonly teams: readonly Team[];
  readonly totalLaps: number;
  /** Compound requested for the player's next stop (B cycles through them). */
  boxRequest: Compound | null = null;
  /** The engineer's latest box call: B offers this tyre first. */
  private suggestedBox: Compound | null = null;
  /** The race, the AI drivers and their pit walls, stepped together (shared with the What-If Engine). */
  readonly world: RaceWorld;
  /** The world at the start of each of the player's laps, for What-If re-runs. */
  readonly snapshots = new Map<number, WorldSnapshot>();
  /** Every car's stints (index = car id): the tyre and the lap it started on. */
  readonly stints: { compound: Compound; fromLap: number }[][];
  /** The player's pit stops: in on which lap, for which tyre. */
  readonly playerStops: { lap: number; compound: Compound }[] = [];
  /** Things that happened since the tactical layer last looked. */
  private incidents: Incident[] = [];
  private lastBattle: ReturnType<BattleTracker['update']> | null = null;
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
  private readonly minis: MiniSectors;
  private readonly battles: BattleTracker;
  private lastPos = new Map<number, number>();
  /** Driving Coach: braking zones, the reference speed and the player's recorded laps. */
  readonly zones: CornerZone[];
  readonly referenceSpeed: Float64Array;
  private readonly lapRecorder: LapRecorder;
  readonly coachedLaps: CoachedLap[] = [];
  /** The player's fastest clean lap trace, for the debrief map. */
  bestTrace: LapTrace | null = null;
  /** Long-term memory of this driver (localStorage). */
  profile: DriverProfile = loadProfile();
  /** Everything needed to replay the race afterwards (AI Director highlights). */
  readonly recorder: ReplayRecorder;
  /** Evidence for the Steward: the player's contacts and track-limit cases. */
  readonly witness: StewardWitness;
  /** Set while the debrief plays a replay: the scene shows the recording, the sim is paused. */
  replay: ReplayPlayer | null = null;
  private moved = new Map<number, { dir: 'up' | 'down'; until: number }>();
  /** The garage setup the player races with at this circuit, if any. */
  readonly garageSetup: Setup | null;

  constructor(
    readonly trackId: TrackId,
    teamId: string = PLAYER_TEAM_ID,
    laps: number = DEFAULT_LAPS,
    opts: { replayHz?: number } = {},
  ) {
    this.teams = buildField(teamId);
    this.track = new Track(TRACKS[trackId]);
    this.totalLaps = laps;
    this.race = new Race(this.track, {
      seed: 1,
      carCount: this.teams.length,
      laps,
      grid: gridFor(this.teams),
      compounds: START_COMPOUNDS,
      wearScale: WEAR_SCALE,
    });
    this.stints = this.race.cars.map((c) => [{ compound: c.tyres.compound, fromLap: 1 }]);
    // A setup from the garage changes only the player's car; the rivals race the base setup.
    this.garageSetup = loadRaceSetup(trackId);
    if (this.garageSetup) this.race.cars[0]!.params = applySetup(this.garageSetup);
    this.world = new RaceWorld(
      this.race,
      this.race.cars.map((c) => (c.id === 0 ? null : new RivalDriver(this.track, c.params, { pace: this.teams[c.id]!.pace }))),
      new RivalPitWall(this.race, laps, this.track.data.reference.lapTimeS * AI_PACE_RATIO),
    );
    this.minis = new MiniSectors(this.track.length);
    this.battles = new BattleTracker(this.track.data.reference.lapTimeS);
    this.referenceSpeed = buildSpeedProfile(this.track, this.race.cars[0]!.params);
    this.zones = cornerZones(this.track, this.referenceSpeed);
    this.lapRecorder = new LapRecorder(this.track.n, this.track.step);
    this.recorder = new ReplayRecorder(this.race.cars.length, opts.replayHz);
    const ref = this.referenceSpeed;
    this.witness = new StewardWitness(this.race, this.track, this.teams.map((t, i) => (i === 0 ? 'YOU' : t.driver.code)), (s) => ref[this.track.indexAt(s)]!);
    this.prev = this.race.cars.map(({ state: s }) => ({ x: s.x, y: s.y, z: s.z, heading: s.heading }));
    this.snapshot = this.buildSnapshot();
    this.input.onFirstInput = () => this.startLights();
    this.input.onKey = (code) => {
      if (code === 'KeyR' && this.phase === 'racing') this.resetToTrack();
      if (code === 'KeyC') this.cycleCamera();
      if (code === 'KeyB') this.cycleBox();
      this.uiKeys.forEach((fn) => fn(code));
    };
  }

  /** Listen to key presses from UI outside the session; returns the unsubscribe. */
  onUiKey(fn: (code: string) => void) {
    this.uiKeys.add(fn);
    return () => void this.uiKeys.delete(fn);
  }

  /** Show a replay in the scene (the sim stays paused); null returns to the live race. */
  setReplay(p: ReplayPlayer | null) {
    this.replay = p;
    this.cameraCut = true;
  }

  /** Clear the long-term driver profile ("Forget my driving"). */
  forgetDriver() {
    clearProfile();
    this.profile = emptyProfile();
  }

  /** The driver asks the crew a question (push-to-talk menu): answered over the radio. */
  askCrew(q: DriverQuestion) {
    if (this.phase !== 'racing') return;
    this.incidents.push({ type: 'driverQuery', q });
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

  cycleCamera() {
    this.cameraMode = nextCameraMode(this.cameraMode);
    saveCameraMode(this.cameraMode);
    this.cameraCut = true;
    this.publish(true);
  }

  /** No stop possible: last lap, flag out, or the race is over. */
  get pitClosed(): boolean {
    const c = this.car;
    return this.phase !== 'racing' || c.finished || this.race.chequered || c.timing.lap >= this.totalLaps;
  }

  /**
   * B: off, then each compound in turn (starting with the one the strategy prefers), then off.
   * `first` lets the radio pre-select the engineer's call.
   */
  cycleBox(first?: Compound) {
    if (this.pitClosed || this.car.pit) {
      this.boxRequest = null;
    } else if (first) {
      this.boxRequest = first;
    } else {
      const order = [...COMPOUND_IDS].sort((a, b) => (a === this.preferredCompound() ? -1 : b === this.preferredCompound() ? 1 : 0));
      const i = this.boxRequest ? order.indexOf(this.boxRequest) : -1;
      this.boxRequest = i + 1 < order.length ? order[i + 1]! : null;
    }
    this.publish(true);
  }

  /** The radio's box call: B will offer this compound first. */
  suggestBox(compound: Compound) {
    this.suggestedBox = compound;
  }

  /** Compound the player is most likely to want next: the engineer's call, else by laps left. */
  private preferredCompound(): Compound {
    if (this.suggestedBox) return this.suggestedBox;
    const lapsLeft = this.totalLaps - this.car.timing.lap;
    if (lapsLeft <= 3) return 'soft';
    return lapsLeft >= 7 ? 'hard' : 'medium';
  }

  /** Incidents since the last call, for the tactical layer. */
  drainIncidents(): Incident[] {
    const out = this.incidents;
    this.incidents = [];
    return out;
  }

  /** Skip the start sequence and race at once (the landing page's background race). */
  startNow() {
    this.phase = 'racing';
    this.startTime = this.race.time;
    this.acc = 0;
  }

  private resetToTrack() {
    this.world.resetPlayer();
    const st = this.car.state;
    this.prev[0] = { x: st.x, y: st.y, z: st.z, heading: st.heading };
    this.cameraCut = true;
    this.pushToast('info', 'Car reset to the track. This lap will not count.');
  }

  /** Advance by real elapsed time (seconds). */
  update(dt: number) {
    const frame = Math.min(dt, 0.1); // a stalled tab must not fast-forward the race
    if (this.replay) {
      this.replay.advance(frame);
      return;
    }
    if (this.phase === 'lights') {
      this.lightsClock += frame;
      if (this.lightsClock >= this.lightsOutAt) {
        this.phase = 'racing';
        this.startTime = this.race.time;
        this.acc = 0;
        this.incidents.push({ type: 'start' });
        this.publish(true);
      }
    }
    this.acc += frame;
    const go = this.phase === 'racing' || this.phase === 'finished';
    while (this.acc >= SIM_DT) {
      for (const c of this.race.cars) {
        const s = c.state;
        this.prev[c.id] = { x: s.x, y: s.y, z: s.z, heading: s.heading };
      }
      const sampled = this.controlOverride ? this.controlOverride() : this.input.sample(SIM_DT);
      const lapBefore = this.car.timing.lap;
      const events = this.world.step(go, this.boxRequest ? { ...sampled, box: this.boxRequest } : sampled);
      for (const e of events) this.onEvent(e);
      if (go) {
        const trace = this.lapRecorder.sample(this.car, this.race.time);
        if (trace) this.onPlayerLap(trace);
        this.recorder.sample(this.race, this.race.time - this.startTime);
        this.witness.sample(this.race.time - this.startTime, events);
      }
      // What-If: keep the world as it was when the player started each lap.
      if (this.car.timing.lap !== lapBefore && this.car.timing.lap >= 1 && !this.car.finished) {
        this.snapshots.set(this.car.timing.lap, packWorld(this.world, this.trackId));
      }
      this.minis.update(
        this.race.cars.map((c) => ({ id: c.id, s: c.pos.s, lap: c.timing.lap, finished: c.finished })),
        this.race.time,
      );
      this.acc -= SIM_DT;
    }
    this.hudClock += frame;
    if (this.hudClock >= 1 / HUD_HZ) {
      this.hudClock = 0;
      this.publish();
    }
  }

  /** The coach's look at a finished lap: corner deltas, the profile and the best trace. */
  private onPlayerLap(trace: LapTrace) {
    const corners = cornerDeltas(trace, this.zones, this.track.length);
    this.coachedLaps.push({ lap: trace.lap, timeS: trace.timeS, valid: trace.valid, corners });
    if (!trace.valid) return;
    if (!this.bestTrace || trace.timeS < this.bestTrace.timeS) this.bestTrace = trace;
    this.profile = updateProfile(this.profile, this.trackId, corners);
    saveProfile(this.profile);
  }

  /** A car's pose interpolated between the last two sim steps, for smooth rendering. */
  pose(id = 0): Pose {
    if (this.replay) return this.replay.pose(id);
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
    return this.teams[id]!.driver.code;
  }

  private onEvent(e: SimEvent) {
    if (e.type === 'pitIn') {
      this.stints[e.car]?.push({ compound: e.compound, fromLap: e.lap + 1 });
      if (e.car === 0) {
        this.playerStops.push({ lap: e.lap, compound: e.compound });
        this.boxRequest = null;
        this.suggestedBox = null;
        this.incidents.push({ type: 'pitIn', compound: e.compound });
        this.pushToast('info', `In the pits for ${e.compound}s`);
      } else {
        this.incidents.push({ type: 'rivalPitted', code: this.code(e.car), compound: e.compound });
        if (Math.abs(this.race.cars[e.car]!.position - this.car.position) <= 2) this.pushToast('info', `${this.code(e.car)} pits for ${e.compound}s`);
      }
      return;
    }
    if (e.type === 'pitOut') {
      if (e.car === 0) this.incidents.push({ type: 'pitOut', compound: e.compound });
      return;
    }
    if (e.type === 'contact' && (e.a === 0 || e.b === 0) && e.closingSpeed > 3) {
      this.incidents.push({ type: 'contact', with: this.code(e.a === 0 ? e.b : e.a) });
    }
    if (e.type === 'trackLimits' && e.car === 0) {
      this.incidents.push({ type: 'trackLimits', strikes: e.strikes, corner: cornerNear(this.track, e.s) });
    }
    if (e.type === 'finish' && e.car === 0) this.incidents.push({ type: 'finish', position: e.position });
    if (e.type === 'lap' && e.car !== 0 && e.valid && e.overallBest && e.lap > 1) {
      this.pushToast('best', `Fastest lap: ${this.code(e.car)} ${fmt(e.time)}`);
      return;
    }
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
      if (e.valid && e.overallBest && e.lap > 1) this.pushToast('best', `Fastest lap of the race: ${fmt(e.time)}`);
      else if (e.valid && e.personalBest) this.pushToast('info', `Personal best ${fmt(e.time)}`);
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
    for (const c of order) {
      const before = this.lastPos.get(c.id);
      if (before !== undefined && before !== c.position && this.phase === 'racing') {
        this.moved.set(c.id, { dir: c.position < before ? 'up' : 'down', until: race.time + 1.2 });
      }
      this.lastPos.set(c.id, c.position);
    }
    const movedNow = (id: number) => {
      const m = this.moved.get(id);
      return m && m.until > race.time ? m.dir : null;
    };
    const standings: Standing[] = order.map((c) => ({
      id: c.id,
      position: c.position,
      code: this.code(c.id),
      colour: this.teams[c.id]!.livery.primary,
      gap: this.gapText(c, leader),
      compound: c.tyres.compound,
      isPlayer: c.id === 0,
      finished: c.finished,
      inPit: c.pit !== null,
      moved: movedNow(c.id),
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
      tyre: {
        compound: car.tyres.compound,
        wear: car.tyres.wear,
        loadFront: st.gripUseFront,
        loadRear: st.gripUseRear,
        laps: Math.floor(car.tyres.distance / this.track.length),
      },
      miniSectors: [...this.minis.states],
      battle: this.battleCard(order),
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
      cameraMode: this.cameraMode,
      raceClock: this.phase === 'racing' || this.phase === 'finished' ? this.race.time - this.startTime : 0,
      pit: { request: this.boxRequest, phase: car.pit?.phase ?? null, stops: car.stops, closed: this.pitClosed },
    };
  }

  /**
   * Who the sensor cameras might be looking at: the cars within three places of the player on
   * the timing screen (public information), with their livery colours.
   */
  liveryCandidates(): LiveryCandidate[] {
    const me = this.car.position;
    return this.race.cars
      .filter((c) => c.id !== 0 && !c.pit && Math.abs(c.position - me) <= 3)
      .map((c) => ({ code: this.code(c.id), hex: this.teams[c.id]!.livery.primary }));
  }

  /** The corner nearest the player (own car telemetry: always known). */
  cornerNow(): string {
    return cornerNear(this.track, this.car.pos.s);
  }

  /** What the pit crew may know right now (built at 2 Hz by the tactical layer). */
  tacticalView(): TacticalView {
    const race = this.race;
    const car = this.car;
    const tm = car.timing;
    const L = this.track.length;
    const order = race.order();
    const bt = this.lastBattle;
    const near = this.rivalsOnTrack(order);
    const neighbour = (other: SimCar | undefined, side: 'ahead' | 'behind') => {
      if (!other || car.pit) return null;
      const gap = side === 'ahead' ? near.gapAhead : near.gapBehind;
      if (gap === null) return null;
      const b = bt?.[side];
      return {
        code: this.code(other.id),
        gapS: Math.max(0, gap),
        closingSPerLap: b && b.id === other.id ? b.closing : 0,
        compound: other.tyres.compound,
        tyreLaps: Math.floor(other.tyres.distance / L),
      };
    };
    const field: FieldCar[] = order.map((c) => ({
      code: this.code(c.id),
      position: c.position,
      compound: c.tyres.compound,
      tyreLaps: Math.floor(c.tyres.distance / L),
      stops: c.stops,
      inPit: c.pit !== null,
      gapToPlayerS: c === car ? 0 : c.gapToLeader !== null || c.position === 1 ? (c.gapToLeader ?? 0) - (car.gapToLeader ?? 0) : null,
      lastLapS: c.timing.lastLapTime,
      bestLapS: c.timing.bestLapTime,
    }));
    const grip = tyreGrip(car.tyres);
    const ref = this.track.data.reference.lapTimeS;
    // Pace on new mediums: the last clean lap corrected for the grip it was driven on.
    const baseLapS = tm.lastLapTime && tm.lastLapTime < ref * 1.6 ? tm.lastLapTime * Math.pow(grip, LAP_GRIP_EXPONENT) : ref * AI_PACE_RATIO;
    return {
      trackId: this.trackId,
      trackName: this.track.data.name,
      lap: Math.max(1, Math.min(this.totalLaps, tm.lap)),
      totalLaps: this.totalLaps,
      position: car.position,
      carCount: race.cars.length,
      raceTimeS: this.phase === 'racing' || this.phase === 'finished' ? race.time - this.startTime : 0,
      tyre: {
        compound: car.tyres.compound,
        wear: car.tyres.wear,
        laps: Math.floor(car.tyres.distance / L),
        wearPerLap: observedWearPerLap(car, L) ?? 0,
        cliff: COMPOUNDS[car.tyres.compound].cliff,
      },
      energy: { store: car.energy.storeJ / ENERGY.storeJ, mode: car.energy.mode },
      ahead: neighbour(near.front, 'ahead'),
      behind: neighbour(near.back, 'behind'),
      lastLapS: tm.lastLapTime,
      bestLapS: tm.bestLapTime,
      baseLapS,
      pitLossS: race.pitLane.lossS,
      wearScale: race.wearScale,
      lapLengthM: L,
      stops: car.stops,
      inPit: car.pit !== null,
      boxRequested: this.boxRequest,
      trackLimitStrikes: tm.trackLimitStrikes,
      field,
      coaching: this.lastCoaching(),
      driver: tendencies(this.profile, this.trackId),
    };
  }

  private lastCoaching(): TacticalView['coaching'] {
    const l = this.coachedLaps[this.coachedLaps.length - 1];
    return l ? { lap: l.lap, valid: l.valid, corners: l.corners } : null;
  }

  /**
   * The cars racing the player on track: the nearest ahead and behind that are not in the
   * pit lane, with their gaps. A car in the pits is not a battle.
   */
  private rivalsOnTrack(order: SimCar[]) {
    const car = this.car;
    const i = order.indexOf(car);
    const lead = (c: SimCar) => c.gapToLeader ?? 0;
    let front: SimCar | undefined;
    for (let k = i - 1; k >= 0 && !front; k--) if (!order[k]!.pit && !order[k]!.finished) front = order[k];
    let back: SimCar | undefined;
    for (let k = i + 1; k < order.length && !back; k++) if (!order[k]!.pit && !order[k]!.finished) back = order[k];
    // Adjacent cars: the timing-loop interval. Skipping a car in the pits: difference to the leader.
    const gapAhead = front ? (order[i - 1] === front && car.interval !== null ? car.interval : lead(car) - lead(front)) : null;
    const gapBehind = back ? (order[i + 1] === back && back.interval !== null ? back.interval : lead(back) - lead(car)) : null;
    return { front, back, gapAhead, gapBehind };
  }

  /** Gap to the cars either side of the player when one is within a second; else null. */
  private battleCard(order: SimCar[]): BattleCard | null {
    if (this.phase !== 'racing' || this.car.pit) return null;
    const { front, back, gapAhead, gapBehind } = this.rivalsOnTrack(order);
    const a = front && gapAhead !== null ? { id: front.id, position: front.position, gap: Math.max(0, gapAhead) } : null;
    const b = back && gapBehind !== null ? { id: back.id, position: back.position, gap: Math.max(0, gapBehind) } : null;
    const bt = this.battles.update(a, b, this.race.time);
    this.lastBattle = bt;
    const row = (x: typeof bt.ahead): BattleRow | null =>
      x && x.gap < 1
        ? { position: x.position, code: this.code(x.id), colour: this.teams[x.id]!.livery.primary, gap: x.gap, closing: x.closing }
        : null;
    const card = { ahead: row(bt.ahead), behind: row(bt.behind) };
    return card.ahead || card.behind ? card : null;
  }

  private gapText(c: SimCar, leader: SimCar): string {
    if (c === leader) return c.finished ? 'Winner' : `Lap ${Math.max(1, Math.min(this.totalLaps, c.timing.lap))}/${this.totalLaps}`;
    if (leader.timing.lap === 0) return ''; // still on the grid
    const lapsDown = Math.floor((leader.distance - c.distance) / this.track.length);
    if (lapsDown >= 1 && !c.finished) return `+${lapsDown} lap${lapsDown > 1 ? 's' : ''}`;
    if (c.finished && leader.finishTime !== null && c.finishTime !== null) return `+${(c.finishTime - leader.finishTime).toFixed(3)}`;
    return c.interval === null ? '' : `+${Math.max(0, c.interval).toFixed(3)}`;
  }

  private results(): ResultRow[] {
    const race = this.race;
    const winner = race.cars[race.classification[0]!]!;
    return race.order().map((c, i) => {
      const team = this.teams[c.id]!;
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
    timedNotify('hud', () => this.listeners.forEach((l) => l()));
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
