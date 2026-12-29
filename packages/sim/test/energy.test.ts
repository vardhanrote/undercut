import { describe, expect, it } from 'vitest';
import { createEnergy, deployLimitW, ENERGY, stepEnergy } from '../src/energy';

const kph = (v: number) => v / 3.6;

describe('energy store (2026-style)', () => {
  it('starts full', () => {
    expect(createEnergy().storeJ).toBe(ENERGY.storeJ);
  });

  it('deploys the full 350 kW below the taper speed', () => {
    expect(deployLimitW(createEnergy(), kph(200))).toBe(ENERGY.ersMaxW);
  });

  it('tapers deployment to zero at very high speed', () => {
    const e = createEnergy();
    expect(deployLimitW(e, kph(320))).toBeLessThan(ENERGY.ersMaxW);
    expect(deployLimitW(e, kph(360))).toBe(0);
  });

  it('overtake mode keeps full power above the taper speed', () => {
    const e = createEnergy();
    e.overtake = true;
    expect(deployLimitW(e, kph(320))).toBe(ENERGY.ersMaxW);
  });

  it('balanced deploys less than deploy mode, harvest mode deploys nothing', () => {
    const e = createEnergy();
    e.mode = 'balanced';
    const balanced = deployLimitW(e, kph(200));
    e.mode = 'harvest';
    expect(deployLimitW(e, kph(200))).toBe(0);
    expect(balanced).toBeGreaterThan(0);
    expect(balanced).toBeLessThan(ENERGY.ersMaxW);
  });

  it('gives no electric power once the store is empty', () => {
    const e = createEnergy();
    e.storeJ = 0;
    expect(deployLimitW(e, kph(150))).toBe(0);
  });

  it('drains while deploying and refills while braking, within limits', () => {
    const e = createEnergy();
    stepEnergy(e, { deployW: 350_000, brakePowerW: 0, throttle: 1, speed: kph(200) }, 2);
    expect(e.storeJ).toBeCloseTo(ENERGY.storeJ - 700_000, -2);
    const before = e.storeJ;
    stepEnergy(e, { deployW: 0, brakePowerW: 2_000_000, throttle: 0, speed: kph(250) }, 1);
    // Harvest is capped at the MGU-K limit, however hard the car brakes.
    expect(e.storeJ - before).toBeCloseTo(ENERGY.ersMaxW, -2);
  });

  it('harvest mode charges at full throttle on the straights (super-clipping)', () => {
    const e = createEnergy();
    e.storeJ = 1_000_000;
    e.mode = 'harvest';
    stepEnergy(e, { deployW: 0, brakePowerW: 0, throttle: 1, speed: kph(300) }, 1);
    expect(e.storeJ).toBeGreaterThan(1_000_000);
  });

  it('never overfills, never goes negative, and respects the per-lap harvest cap', () => {
    const e = createEnergy();
    stepEnergy(e, { deployW: 0, brakePowerW: 1e7, throttle: 0, speed: 50 }, 100);
    expect(e.storeJ).toBe(ENERGY.storeJ);
    e.storeJ = 0;
    e.harvestedThisLapJ = ENERGY.harvestPerLapJ;
    stepEnergy(e, { deployW: 0, brakePowerW: 1e7, throttle: 0, speed: 50 }, 5);
    expect(e.storeJ).toBe(0);
    stepEnergy(e, { deployW: 1e6, brakePowerW: 0, throttle: 1, speed: 50 }, 5);
    expect(e.storeJ).toBe(0);
  });
});
