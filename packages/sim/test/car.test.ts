import { describe, expect, it } from 'vitest';
import { createCarState, DEFAULT_CAR, speedOf, stepCar, type Controls, type Surface } from '../src/car';

const FLAT: Surface = { mu: DEFAULT_CAR.mu, extraDragN: 0, grade: 0, drsAllowed: false };
const DT = 1 / 240;

function drive(controls: Controls, seconds: number, start = 0, surface = FLAT) {
  const s = createCarState(0, 0, 0, 0);
  s.vx = start;
  const trace: number[] = [];
  for (let t = 0; t < seconds; t += DT) {
    stepCar(DEFAULT_CAR, s, controls, surface, DT);
    trace.push(speedOf(s));
  }
  return { state: s, trace };
}

describe('car longitudinal performance', () => {
  it('reaches 100 km/h in under 3.5 s from standstill', () => {
    const { trace } = drive({ throttle: 1, brake: 0, steer: 0 }, 3.5);
    expect(trace.findIndex((v) => v >= 100 / 3.6)).toBeGreaterThan(0);
  });

  it('tops out between 330 and 360 km/h', () => {
    const { state } = drive({ throttle: 1, brake: 0, steer: 0 }, 60);
    const kph = state.vx * 3.6;
    expect(kph).toBeGreaterThan(330);
    expect(kph).toBeLessThan(360);
  });

  it('goes faster with DRS open', () => {
    const open = drive({ throttle: 1, brake: 0, steer: 0, drs: true }, 60, 0, { ...FLAT, drsAllowed: true });
    const closed = drive({ throttle: 1, brake: 0, steer: 0, drs: true }, 60);
    expect(open.state.vx).toBeGreaterThan(closed.state.vx + 3);
  });

  it('brakes from 300 to 80 km/h in a plausible distance', () => {
    const s = createCarState(0, 0, 0, 0);
    s.vx = 300 / 3.6;
    while (s.vx > 80 / 3.6) stepCar(DEFAULT_CAR, s, { throttle: 0, brake: 1, steer: 0 }, FLAT, DT);
    expect(s.x).toBeGreaterThan(60);
    expect(s.x).toBeLessThan(160);
  });

  it('is slower uphill than downhill', () => {
    const up = drive({ throttle: 1, brake: 0, steer: 0 }, 10, 0, { ...FLAT, grade: 0.05 });
    const down = drive({ throttle: 1, brake: 0, steer: 0 }, 10, 0, { ...FLAT, grade: -0.05 });
    expect(down.state.vx).toBeGreaterThan(up.state.vx);
  });

  it('shifts up through the gears', () => {
    const { state } = drive({ throttle: 1, brake: 0, steer: 0 }, 20);
    expect(state.gear).toBeGreaterThanOrEqual(7);
  });
});

describe('car lateral behaviour', () => {
  it('turns left for positive steer and right for negative', () => {
    const left = drive({ throttle: 0.4, brake: 0, steer: 1 }, 2, 20).state;
    const right = drive({ throttle: 0.4, brake: 0, steer: -1 }, 2, 20).state;
    expect(left.heading).toBeGreaterThan(0.3);
    expect(right.heading).toBeLessThan(-0.3);
  });

  it('can pull more than 4 g at high speed thanks to downforce', () => {
    const { state } = drive({ throttle: 1, brake: 0, steer: 1 }, 1.5, 75);
    let peak = 0;
    const s = state;
    for (let t = 0; t < 1; t += DT) {
      stepCar(DEFAULT_CAR, s, { throttle: 1, brake: 0, steer: 1 }, FLAT, DT);
      peak = Math.max(peak, Math.abs(s.accelLat));
    }
    expect(peak / 9.81).toBeGreaterThan(4);
  });

  it('has much less grip on grass', () => {
    const grass: Surface = { mu: 0.75, extraDragN: 1200, grade: 0, drsAllowed: false };
    const onTrack = drive({ throttle: 0, brake: 1, steer: 0 }, 1, 50);
    const onGrass = drive({ throttle: 0, brake: 1, steer: 0 }, 1, 50, grass);
    expect(onGrass.state.vx).toBeGreaterThan(onTrack.state.vx);
  });

  it('never produces NaN with extreme inputs', () => {
    const s = createCarState(0, 0, 0, 0);
    for (let i = 0; i < 4000; i++) {
      const c = { throttle: i % 3 === 0 ? 1 : 0, brake: i % 5 === 0 ? 1 : 0, steer: i % 2 ? 1 : -1 };
      stepCar(DEFAULT_CAR, s, c, FLAT, DT);
    }
    expect(Number.isFinite(s.x + s.y + s.vx + s.vy + s.yawRate)).toBe(true);
  });
});
