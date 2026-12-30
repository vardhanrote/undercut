import { COMPOUNDS, COMPOUND_IDS, expectedWearPerLap, rankStrategies, type Compound, type Race, type SimCar } from '@undercut/sim';

/** Observed wear per lap on the current set, or null before half a lap on it. */
export function observedWearPerLap(car: SimCar, lapLengthM: number): number | null {
  const laps = car.tyres.distance / lapLengthM;
  return laps >= 0.5 ? car.tyres.wear / laps : null;
}

/**
 * The AI teams' strategists: at the start of every lap each one re-plans the rest of its
 * race with the strategy model and calls its car in when the best plan says box now.
 * Each team reads its tyres a little differently, so the field does not all stop together.
 */
export class RivalPitWall {
  private calls = new Map<number, Compound>();

  constructor(
    private readonly race: Race,
    private readonly totalLaps: number,
    private readonly baseLapS: number,
  ) {}

  /** The compound a car has been called in for, if any. */
  box(carId: number): Compound | undefined {
    return this.calls.get(carId);
  }

  /** Re-plan when a car starts a lap. */
  onLap(car: SimCar) {
    if (car.pit || car.finished) return;
    const lapsLeft = this.totalLaps - car.timing.lap + 1;
    if (lapsLeft <= 1) {
      this.calls.delete(car.id);
      return;
    }
    const L = this.race.track.length;
    const seen = observedWearPerLap(car, L);
    // Team bias: reads wear between 8% low and 8% high, fixed per car (deterministic).
    const bias = 1 + (((car.id * 37) % 5) - 2) * 0.04;
    const perUnit = (seen ?? expectedWearPerLap(car.tyres.compound, L, this.race.wearScale)) / COMPOUNDS[car.tyres.compound].wearRate;
    const wearPerLap = Object.fromEntries(COMPOUND_IDS.map((c) => [c, perUnit * COMPOUNDS[c].wearRate * bias])) as Record<Compound, number>;
    const best = rankStrategies({
      lapsLeft,
      compound: car.tyres.compound,
      wear: car.tyres.wear,
      wearPerLap,
      baseLapS: this.baseLapS,
      pitLossS: this.race.pitLane.lossS,
    })[0]!;
    const first = best.stops[0];
    if (first && first.afterLap === 1) this.calls.set(car.id, first.compound);
    else this.calls.delete(car.id);
  }

  onPitIn(carId: number) {
    this.calls.delete(carId);
  }
}
