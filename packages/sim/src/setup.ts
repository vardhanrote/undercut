import { DEFAULT_CAR, speedOf, type CarParams } from './car';
import { AutoDriver } from './driver';
import { Race } from './race';
import { Rng } from './rng';
import type { Track } from './track';
import type { Compound } from './tyres';

/**
 * The garage setup sheet: seven settings a race engineer would touch, mapped onto the
 * car model. The base setup is exactly DEFAULT_CAR, so a car nobody tuned races as before.
 *
 * Trade-offs (each has a cost, so there is something to find):
 * - Wings: downforce for corners against drag on the straights; front vs rear moves the aero balance.
 * - Anti-roll bars: a stiffer bar takes grip from its own axle (mechanical balance); far from
 *   the middle costs some grip overall.
 * - Ride height: lower is more downforce until the floor starts bottoming out.
 * - Brake bias: away from ideal the driver can't brake as hard.
 * - Tyre pressure: lower is more grip, until the tyre overheats, and more wear.
 */
export interface Setup {
  /** Front wing angle, 1..11 clicks. */
  frontWing: number;
  /** Rear wing angle, 1..11 clicks. */
  rearWing: number;
  /** Front anti-roll bar, 1 (soft) .. 11 (stiff). */
  frontArb: number;
  rearArb: number;
  /** Ride height, 1 (lowest) .. 11. */
  rideHeight: number;
  /** Share of braking on the front axle, 0.50..0.62. */
  brakeBias: number;
  /** Tyre pressure, psi. */
  tyrePsi: number;
}

export type SetupField = keyof Setup;

export interface SetupFieldSpec {
  label: string;
  min: number;
  max: number;
  step: number;
  /** How to show a value: clicks, %, psi. */
  unit: 'clicks' | '%' | 'psi';
}

export const SETUP_FIELDS: Record<SetupField, SetupFieldSpec> = {
  frontWing: { label: 'Front wing', min: 1, max: 11, step: 1, unit: 'clicks' },
  rearWing: { label: 'Rear wing', min: 1, max: 11, step: 1, unit: 'clicks' },
  frontArb: { label: 'Front anti-roll bar', min: 1, max: 11, step: 1, unit: 'clicks' },
  rearArb: { label: 'Rear anti-roll bar', min: 1, max: 11, step: 1, unit: 'clicks' },
  rideHeight: { label: 'Ride height', min: 1, max: 11, step: 1, unit: 'clicks' },
  brakeBias: { label: 'Brake bias', min: 0.5, max: 0.62, step: 0.01, unit: '%' },
  tyrePsi: { label: 'Tyre pressure', min: 21, max: 25, step: 0.1, unit: 'psi' },
};

export const SETUP_FIELD_IDS = Object.keys(SETUP_FIELDS) as SetupField[];

export const BASE_SETUP: Setup = {
  frontWing: 6,
  rearWing: 6,
  frontArb: 6,
  rearArb: 6,
  rideHeight: 6,
  brakeBias: 0.56,
  tyrePsi: 23,
};

// Wing model: each click is 5% of that wing's base downforce; drag grows faster at the rear.
const CLA_FRONT_BASE = DEFAULT_CAR.clA * DEFAULT_CAR.aeroBalanceFront;
const CLA_REAR_BASE = DEFAULT_CAR.clA * (1 - DEFAULT_CAR.aeroBalanceFront);
const WING_CLICK = 0.05;
const DRAG_PER_REAR_CLICK = 0.035;
const DRAG_PER_FRONT_CLICK = 0.012;
// Ride height: each click lower adds 2.5% downforce; below BOTTOMING the floor hits the track.
const RIDE_DOWNFORCE = 0.025;
const BOTTOMING = 3.5;
const BOTTOMING_GRIP = 0.02;
// Anti-roll bars.
const ARB_SHIFT = 0.012;
const ARB_SPREAD_COST = 0.0006;
// Tyre pressure around 23 psi: lower gains grip until the tyre overheats (best near 22 psi), and wears faster.
const PSI_GRIP = 0.012;
const PSI_OVERHEAT = 0.006;
const PSI_WEAR = 0.15;

const round = (v: number, step: number) => Math.round(v / step) * step;

export function clampSetup(s: Setup): Setup {
  const out = { ...s };
  for (const f of SETUP_FIELD_IDS) {
    const spec = SETUP_FIELDS[f];
    const v = Math.min(spec.max, Math.max(spec.min, Number.isFinite(s[f]) ? s[f] : BASE_SETUP[f]));
    out[f] = +round(v, spec.step).toFixed(4);
  }
  return out;
}

/** Car parameters for a setup sheet. */
export function applySetup(s: Setup, base: CarParams = DEFAULT_CAR): CarParams {
  const ride = 1 + RIDE_DOWNFORCE * (BASE_SETUP.rideHeight - s.rideHeight);
  const claF = CLA_FRONT_BASE * (1 + WING_CLICK * (s.frontWing - BASE_SETUP.frontWing)) * ride;
  const claR = CLA_REAR_BASE * (1 + WING_CLICK * (s.rearWing - BASE_SETUP.rearWing)) * ride;
  const cdA =
    base.cdA *
    (1 + DRAG_PER_REAR_CLICK * (s.rearWing - BASE_SETUP.rearWing) + DRAG_PER_FRONT_CLICK * (s.frontWing - BASE_SETUP.frontWing));
  const bottoming = Math.max(0, BOTTOMING - s.rideHeight);
  const spread = (s.frontArb - BASE_SETUP.frontArb) ** 2 + (s.rearArb - BASE_SETUP.rearArb) ** 2;
  const overall = (1 - BOTTOMING_GRIP * bottoming * bottoming) * (1 - ARB_SPREAD_COST * spread);
  const shift = ARB_SHIFT * ((s.rearArb - BASE_SETUP.rearArb) - (s.frontArb - BASE_SETUP.frontArb)) / 2;
  const psi = BASE_SETUP.tyrePsi - s.tyrePsi;
  return {
    ...base,
    clA: claF + claR,
    cdA,
    aeroBalanceFront: claF / (claF + claR),
    brakeBiasFront: s.brakeBias,
    mu: base.mu * (1 + PSI_GRIP * psi - PSI_OVERHEAT * psi * psi),
    muFrontScale: overall * (1 + shift),
    muRearScale: overall * (1 - shift),
    wearFactor: Math.max(0.3, 1 + PSI_WEAR * psi),
  };
}

export interface SetupChange {
  field: SetupField;
  from: number;
  to: number;
}

export function setupDiff(a: Setup, b: Setup): SetupChange[] {
  return SETUP_FIELD_IDS.filter((f) => Math.abs(a[f] - b[f]) > 1e-9).map((f) => ({ field: f, from: a[f], to: b[f] }));
}

export interface TestRunOptions {
  /** Driver noise seed: each lap the test driver pushes a little more or less. */
  seed: number;
  /** Timed (flying) laps after the out-lap. */
  laps: number;
  compound?: Compound;
  /** Tyre wear multiplier for the run (the race uses more than 1 so short races need managing). */
  wearScale?: number;
  /** Lap-to-lap spread of the driver's grip use (share of grip, 1 sigma). */
  driverNoise?: number;
}

export interface TestRunResult {
  /** Flying lap times (s). */
  lapTimes: number[];
  /** Tyre wear (0..1) halfway through each flying lap, to correct lap times for wear. */
  lapWear: number[];
  /**
   * Understeer: average of front minus rear grip use in corners. Above 0 the front
   * runs out first (understeer), below 0 the rear does (oversteer).
   */
  understeer: number;
  /** The same, split by corner speed: slow (< 150 km/h) and fast. */
  understeerSlow: number;
  understeerFast: number;
  /** Tyre wear per lap (share of the tyre). */
  wearPerLap: number;
  topSpeedKph: number;
  /** Laps that went off the track. */
  offs: number;
}

const TEST_GRIP = 0.9;
const MAX_LAP_S = 240;

/** Standard normal from the seeded RNG (Box-Muller). */
function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng.next());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next());
}

/**
 * Run a lone car with the garage test driver: one out-lap from a standing start, then
 * `laps` flying laps. Deterministic for a given track, setup and seed.
 */
export function testRun(track: Track, setup: Setup, opts: TestRunOptions): TestRunResult {
  const params = applySetup(clampSetup(setup));
  const race = new Race(track, {
    seed: opts.seed,
    carCount: 1,
    params,
    compounds: [opts.compound ?? 'medium'],
    wearScale: opts.wearScale ?? 1,
  });
  const rng = new Rng(opts.seed * 7919 + 17);
  const noise = opts.driverNoise ?? 0.0025;
  const driverFor = () =>
    new AutoDriver(track, params, { gripScale: TEST_GRIP * (1 + noise * gauss(rng)), balanceAware: true });
  let driver = driverFor();
  const car = race.cars[0]!;
  const lapTimes: number[] = [];
  const lapWear: number[] = [];
  let wearAtLine = 0;
  let offs = 0;
  let offThisLap = false;
  let wearAtFirst = 0;
  let top = 0;
  const us = { all: [0, 0], slow: [0, 0], fast: [0, 0] };
  const limit = (opts.laps + 1) * MAX_LAP_S;
  while (lapTimes.length < opts.laps && race.time < limit) {
    race.step([driver.control(car)]);
    const st = car.state;
    const v = speedOf(st);
    if (car.offTrack) offThisLap = true;
    if (car.timing.lap >= 2) {
      top = Math.max(top, v);
      const use = Math.max(st.gripUseFront, st.gripUseRear);
      // Cornering: lateral load well above straight-line levels.
      if (Math.abs(st.accelLat) > 12 && use > 0.5) {
        const d = st.gripUseFront - st.gripUseRear;
        us.all[0] += d;
        us.all[1]!++;
        const bucket = v * 3.6 < 150 ? us.slow : us.fast;
        bucket[0] += d;
        bucket[1]!++;
      }
    }
    for (const e of race.events) {
      if (e.type !== 'lap') continue;
      if (e.lap === 1) {
        wearAtFirst = car.tyres.wear;
      } else {
        lapTimes.push(e.time);
        lapWear.push((wearAtLine + car.tyres.wear) / 2);
        if (offThisLap) offs++;
      }
      wearAtLine = car.tyres.wear;
      offThisLap = false;
      driver = driverFor();
    }
  }
  const avg = (b: number[]) => (b[1]! > 0 ? b[0]! / b[1]! : 0);
  return {
    lapTimes,
    lapWear,
    understeer: avg(us.all),
    understeerSlow: avg(us.slow),
    understeerFast: avg(us.fast),
    wearPerLap: lapTimes.length > 0 ? (car.tyres.wear - wearAtFirst) / lapTimes.length : 0,
    topSpeedKph: top * 3.6,
    offs,
  };
}
