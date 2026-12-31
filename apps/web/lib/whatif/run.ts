/**
 * What-If Engine (pure, browser-safe): re-run the rest of a race from a lap snapshot with a
 * different pit plan. The player's car is driven by a bot matched to the player's pace, so
 * a re-run is compared with the same bot following the player's real plan (fair: same
 * driver, only the decision differs).
 */
import { AutoDriver, Race, RivalDriver, type CarParams, type Compound, type Track } from '@undercut/sim';
import type { RaceWorld } from '@/lib/game/world';

export interface PlannedPit {
  /** Box at the end of this lap (the player's lap number). */
  lap: number;
  compound: Compound;
}

export interface WhatIfResult {
  /** The player's finishing position (1-based). */
  position: number;
  /** The player's race time, or null if the re-run hit its time limit first. */
  time: number | null;
  /** Seconds to the car ahead at the flag (null for the winner). */
  gapAhead: number | null;
  /** Car ids in finishing order. */
  order: number[];
  /** Stops the player actually made in the re-run. */
  stops: PlannedPit[];
}

/**
 * The grip share at which the bot laps in `targetLapS` on this car, from two short solo
 * runs. The player's best clean lap is the target, so the bot drives about as fast as they do.
 */
export function calibrateGrip(track: Track, params: CarParams, targetLapS: number): number {
  const lap = (g: number) => {
    const race = new Race(track, { seed: 1, carCount: 1, params });
    const d = new AutoDriver(track, params, { gripScale: g });
    let flying: number | null = null;
    while (flying === null && race.time < 600) {
      race.step([d.control(race.cars[0]!)]);
      for (const e of race.events) if (e.type === 'lap' && e.lap === 2) flying = e.time;
    }
    return flying ?? 600;
  };
  const g1 = 0.8;
  const g2 = 0.92;
  const t1 = lap(g1);
  const t2 = lap(g2);
  if (!(t1 > t2)) return g2;
  const g = g1 + ((t1 - targetLapS) / (t1 - t2)) * (g2 - g1);
  return Math.min(0.96, Math.max(0.7, g));
}

export interface RunOptions {
  plan: readonly PlannedPit[];
  /** The bot's grip share (calibrateGrip). */
  grip: number;
  /** Called about once per player lap. */
  onLap?: (lap: number) => void;
}

/** Race the world on to the flag with the bot in the player's car following `plan`. Mutates the world. */
export function runWhatIf(world: RaceWorld, opts: RunOptions): WhatIfResult {
  const race = world.race;
  const car = race.cars[0]!;
  const bot = new RivalDriver(world.track, car.params, { pace: 0, difficulty: opts.grip - 0.85 });
  const plan = [...opts.plan].sort((a, b) => a.lap - b.lap);
  const stops: PlannedPit[] = [];
  let next = plan.findIndex((p) => p.lap >= car.timing.lap);
  if (next < 0) next = plan.length;
  // Generous limit: the remaining laps at three times a slow lap, plus a margin.
  const lapsLeft = (race.laps ?? car.timing.lap) - car.timing.lap + 1;
  const limit = race.time + (lapsLeft + 2) * world.track.data.reference.lapTimeS * 3;
  let lapSeen = car.timing.lap;
  while (!race.finished && race.time < limit) {
    const want = plan[next];
    let ctl = bot.control(car, race);
    if (want && !car.pit && !car.finished && car.timing.lap === want.lap) ctl = { ...ctl, box: want.compound };
    const events = world.step(true, ctl);
    for (const e of events) {
      if (e.type === 'pitIn' && e.car === 0) {
        stops.push({ lap: e.lap, compound: e.compound });
        next++;
      }
    }
    // A stop missed (already past the pit entry on that lap) is dropped, not made a lap late.
    if (want && car.timing.lap > want.lap && !car.pit && stops[stops.length - 1]?.lap !== want.lap) next++;
    if (car.timing.lap !== lapSeen) {
      lapSeen = car.timing.lap;
      opts.onLap?.(lapSeen);
    }
    if (car.finished && race.time > (car.finishTime ?? race.time) + 30) break; // the rest of the field is classified by then
  }
  const order = race.classification.length ? [...race.classification] : [];
  for (const c of [...race.cars].sort((a, b) => a.position - b.position)) if (!order.includes(c.id)) order.push(c.id);
  const position = order.indexOf(0) + 1;
  const ahead = position > 1 ? race.cars[order[position - 2]!]! : null;
  const gapAhead = ahead?.finishTime != null && car.finishTime != null ? car.finishTime - ahead.finishTime : null;
  return { position, time: car.finishTime, gapAhead, order, stops };
}
