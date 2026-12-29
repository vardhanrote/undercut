/**
 * 2026-style energy store: an electric motor (MGU-K) worth about half the car's power,
 * a small battery, harvesting under braking and lift-off, a per-lap harvest cap, a
 * deployment taper at very high speed, and an overtake mode that lifts the taper.
 */

export type EnergyMode = 'deploy' | 'balanced' | 'harvest';
export const ENERGY_MODES: readonly EnergyMode[] = ['deploy', 'balanced', 'harvest'];

export const ENERGY = {
  /** Usable store (J). */
  storeJ: 4_000_000,
  /** MGU-K limit, deploying or harvesting (W). */
  ersMaxW: 350_000,
  /** Combustion engine power (W). */
  iceW: 400_000,
  /** Deployment tapers from full at this speed (m/s)... */
  taperStartMs: 290 / 3.6,
  /** ...to zero at this speed. */
  taperEndMs: 355 / 3.6,
  harvestPerLapJ: 8_500_000,
  /** Share of the MGU-K that balanced mode deploys. */
  balancedShare: 0.6,
  /** Engine power diverted to charging at full throttle in harvest mode (W). */
  clipW: 150_000,
  clipMinSpeedMs: 250 / 3.6,
  /** Harvest while coasting off throttle (W). */
  liftHarvestW: 120_000,
} as const;

export interface EnergyState {
  storeJ: number;
  mode: EnergyMode;
  /** Overtake mode: full deployment above the taper speed. */
  overtake: boolean;
  harvestedThisLapJ: number;
  /** Last step's flows, for the HUD (W, positive). */
  deployW: number;
  harvestW: number;
}

export function createEnergy(mode: EnergyMode = 'deploy'): EnergyState {
  return { storeJ: ENERGY.storeJ, mode, overtake: false, harvestedThisLapJ: 0, deployW: 0, harvestW: 0 };
}

/** Electric power the car may deploy right now (W). */
export function deployLimitW(e: EnergyState, speed: number): number {
  if (e.storeJ <= 0 || e.mode === 'harvest') return 0;
  const base = ENERGY.ersMaxW * (e.mode === 'balanced' ? ENERGY.balancedShare : 1);
  if (e.overtake) return base;
  const f = (ENERGY.taperEndMs - speed) / (ENERGY.taperEndMs - ENERGY.taperStartMs);
  return base * Math.min(1, Math.max(0, f));
}

/** Engine power diverted to charging this step (W): harvest mode, flat out, fast. */
export function clipPowerW(e: EnergyState, throttle: number, speed: number): number {
  return e.mode === 'harvest' && throttle > 0.9 && speed > ENERGY.clipMinSpeedMs ? ENERGY.clipW : 0;
}

export interface EnergyFlow {
  /** Electric power actually used for driving (W). */
  deployW: number;
  /** Mechanical braking power at the wheels (W). */
  brakePowerW: number;
  throttle: number;
  speed: number;
}

/** Advance the store by dt seconds. Mutates. */
export function stepEnergy(e: EnergyState, f: EnergyFlow, dt: number): void {
  const deployJ = Math.min(Math.max(0, f.deployW) * dt, e.storeJ);
  e.storeJ -= deployJ;
  let harvestW = Math.max(0, f.brakePowerW);
  if (f.throttle < 0.05 && f.speed > 20) harvestW += ENERGY.liftHarvestW;
  harvestW += clipPowerW(e, f.throttle, f.speed);
  harvestW = Math.min(ENERGY.ersMaxW, harvestW);
  const harvestJ = Math.max(
    0,
    Math.min(harvestW * dt, ENERGY.harvestPerLapJ - e.harvestedThisLapJ, ENERGY.storeJ - e.storeJ),
  );
  e.storeJ += harvestJ;
  e.harvestedThisLapJ += harvestJ;
  e.deployW = deployJ / dt;
  e.harvestW = harvestJ / dt;
}

/** Call when the car starts a new lap: the harvest allowance resets. */
export function newLapEnergy(e: EnergyState): void {
  e.harvestedThisLapJ = 0;
}
