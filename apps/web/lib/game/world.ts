/**
 * The race world one step at a time: the deterministic Race, the AI drivers and the AI
 * teams' pit walls. Shared by the live session and the What-If Engine, so a re-run from a
 * snapshot behaves exactly like the race did. Browser-safe, no DOM.
 */
import { NO_INPUT, Race, RivalDriver, Track, type Controls, type SimEvent } from '@undercut/sim';
import { RivalPitWall } from './pitwall';

const HELD: Controls = { ...NO_INPUT, brake: 1 };

export class RaceWorld {
  /** Lap number each car was last seen on, to re-plan rival strategy once per lap. */
  lapSeen: number[] = [];

  constructor(
    readonly race: Race,
    /** Index = car id; null for the player. */
    readonly rivals: (RivalDriver | null)[],
    readonly pitWall: RivalPitWall,
  ) {}

  get track(): Track {
    return this.race.track;
  }

  /**
   * Advance one SIM_DT. Before lights out (`go` false) every car holds the brakes.
   * `player` is the player's controls for this step, box request included.
   */
  step(go: boolean, player: Controls): SimEvent[] {
    const race = this.race;
    const inputs = race.cars.map((c) => {
      if (!go) return HELD;
      const rival = this.rivals[c.id];
      if (rival) {
        const box = this.pitWall.box(c.id);
        const ctl = rival.control(c, race);
        return box ? { ...ctl, box } : ctl;
      }
      return player;
    });
    race.step(inputs);
    for (const e of race.events) if (e.type === 'pitIn' && e.car !== 0) this.pitWall.onPitIn(e.car);
    for (const c of race.cars) {
      if (c.timing.lap !== this.lapSeen[c.id]) {
        this.lapSeen[c.id] = c.timing.lap;
        if (c.id !== 0 && c.timing.lap > 0) this.pitWall.onLap(c);
      }
    }
    return race.events;
  }

  /** Put the player's car back on the centreline, stopped (the R key). */
  resetPlayer() {
    const car = this.race.cars[0]!;
    const st = car.state;
    const p = this.track.pointAt(car.pos.s, 0);
    Object.assign(st, { x: p.x, y: p.y, z: p.z, heading: p.heading, vx: 0, vy: 0, yawRate: 0, steer: 0 });
    car.pos = this.track.project(p.x, p.y, car.pos.index);
    car.timing.currentLapValid = false;
  }
}
