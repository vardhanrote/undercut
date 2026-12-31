import type { Compound } from '@undercut/sim';
import { computeFeatures, type Features } from './features';
import type { TacticalView } from './view';

export type Priority = 'urgent' | 'normal' | 'info';

/** Things that happen between 2 Hz looks, reported by the game as they happen. */
export type Incident =
  | { type: 'contact'; with: string }
  | { type: 'trackLimits'; strikes: number; corner: string }
  | { type: 'rivalPitted'; code: string; compound: Compound }
  | { type: 'pitIn'; compound: Compound }
  | { type: 'pitOut'; compound: Compound }
  | { type: 'start' }
  | { type: 'finish'; position: number }
  /** The driver asked the crew something (push-to-talk menu). */
  | { type: 'driverQuery'; q: DriverQuestion };

export const DRIVER_QUESTIONS = ['gap', 'tyres', 'box', 'pace'] as const;
export type DriverQuestion = (typeof DRIVER_QUESTIONS)[number];

export type TacticalEventType =
  | 'lap'
  | 'finalLap'
  | 'cliffSoon'
  | 'pitWindow'
  | 'boxNow'
  | 'gapAhead'
  | 'gapBehind'
  | 'energyCritical'
  | 'gainedPlace'
  | 'lostPlace'
  | Incident['type'];

export interface TacticalEvent {
  type: TacticalEventType;
  priority: Priority;
  /** De-duplication key for the Radio Gate. */
  key: string;
  at: number;
  detail: Record<string, string | number>;
}

const INCIDENT_PRIORITY: Record<Incident['type'], Priority> = {
  contact: 'urgent',
  trackLimits: 'normal',
  rivalPitted: 'normal',
  pitIn: 'info',
  pitOut: 'normal',
  start: 'info',
  finish: 'normal',
  driverQuery: 'normal',
};

/**
 * Turns the 2 Hz view into discrete events worth waking the pit crew for. Each condition
 * fires on its rising edge, and stint-long warnings fire once per set of tyres.
 */
export class TriggerEngine {
  features: Features | null = null;
  private seen = false;
  private lap = 0;
  private position = 0;
  private finalLapSaid = false;
  private cliffStint = -1;
  private windowStint = -1;
  private boxStint = -1;
  private drs = false;
  private threat = false;
  private critical = false;

  update(v: TacticalView, incidents: readonly Incident[], now: number): TacticalEvent[] {
    const f = computeFeatures(v);
    this.features = f;
    const out: TacticalEvent[] = [];
    const emit = (type: TacticalEventType, priority: Priority, key: string, detail: Record<string, string | number> = {}) =>
      out.push({ type, priority, key, at: now, detail });

    for (const i of incidents) {
      const { type, ...rest } = i;
      const priority = i.type === 'trackLimits' && i.strikes >= 3 ? 'urgent' : INCIDENT_PRIORITY[type];
      const key =
        i.type === 'rivalPitted' ? `pit-${i.code}` : i.type === 'trackLimits' ? `limits-${i.strikes}` : i.type === 'driverQuery' ? `ask-${i.q}-${now.toFixed(1)}` : `${type}-${Math.floor(now)}`;
      emit(type, priority, key, rest as Record<string, string | number>);
    }

    if (!this.seen) {
      this.seen = true;
      this.lap = v.lap;
      this.position = v.position;
      this.drs = f.drsRange;
      this.threat = f.underThreat;
      this.critical = f.energyCritical;
    } else {
      if (v.lap > this.lap && v.lap > 1) emit('lap', 'info', `lap-${v.lap}`, { lap: v.lap });
      if (v.position < this.position) emit('gainedPlace', 'info', `pos-${v.position}`, { position: v.position });
      if (v.position > this.position) emit('lostPlace', 'info', `pos-${v.position}`, { position: v.position });
      if (f.drsRange && !this.drs) emit('gapAhead', 'normal', `drs-${v.ahead?.code}`, { code: v.ahead?.code ?? '', gap: v.ahead?.gapS ?? 0 });
      if (f.underThreat && !this.threat) emit('gapBehind', 'normal', `threat-${v.behind?.code}`, { code: v.behind?.code ?? '', gap: v.behind?.gapS ?? 0 });
      if (f.energyCritical && !this.critical) emit('energyCritical', 'normal', 'energy', { store: v.energy.store });
    }
    this.lap = v.lap;
    this.position = v.position;
    this.drs = f.drsRange;
    this.threat = f.underThreat;
    this.critical = f.energyCritical;

    if (f.lastLap && !this.finalLapSaid && v.totalLaps > 1) {
      this.finalLapSaid = true;
      emit('finalLap', 'normal', 'final-lap');
    }
    if (f.cliffSoon && this.cliffStint !== v.stops) {
      this.cliffStint = v.stops;
      emit('cliffSoon', 'normal', `cliff-${v.stops}`, { lapsToCliff: Number(f.lapsToCliff.toFixed(1)) });
    }
    if (f.pitWindowOpen && this.windowStint !== v.stops) {
      this.windowStint = v.stops;
      emit('pitWindow', 'normal', `window-${v.stops}`, { plan: f.strategy[0]!.label });
    }
    if (f.boxThisLap && this.boxStint !== v.stops && !v.boxRequested) {
      this.boxStint = v.stops;
      emit('boxNow', 'urgent', `box-${v.stops}`, { compound: f.strategy[0]!.stops[0]!.compound });
    }
    return out;
  }
}
