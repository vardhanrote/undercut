import type { TacticalEvent, TacticalEventType } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';

/**
 * Scores sensor mode against the truth while you race: how far camera gaps are from the real
 * gaps, how often the cameras see a car that is really within a second, whether they name the
 * right car, and how often the sensor-mode trigger engine fires the same events as an oracle
 * one running alongside it (the events are what wake the pit crew, so this is the decision
 * agreement the README reports).
 */

/** Events whose firing depends on what perception sees (or that drive strategy calls). */
const COMPARED: ReadonlySet<TacticalEventType> = new Set(['gapAhead', 'gapBehind', 'trackLimits', 'boxNow', 'pitWindow', 'cliffSoon']);
/** Two events of the same type this close together (s) count as the same decision. */
const MATCH_WINDOW_S = 3;

interface Pending {
  type: TacticalEventType;
  at: number;
  matched: boolean;
}

export interface ScoreSummary {
  /** Mean absolute gap error (s) where the cameras named the right car; null before data. */
  gapErrorS: number | null;
  gapSamples: number;
  /** Share of looks with a real car within 1 s where the cameras saw a car on that side. */
  seenRate: number | null;
  /** Share of camera sightings that named the right car. */
  idRate: number | null;
  /** Share of compared events that both modes fired (within 3 s). */
  eventAgreement: number | null;
  events: number;
}

export class SensorScore {
  private gapErr = 0;
  private gapN = 0;
  private near = 0;
  private seen = 0;
  private ids = 0;
  private idsRight = 0;
  private oracleEv: Pending[] = [];
  private sensorEv: Pending[] = [];
  private agreed = 0;
  private total = 0;

  update(oracle: TacticalView, sensor: TacticalView, oracleEvents: readonly TacticalEvent[], sensorEvents: readonly TacticalEvent[], now: number) {
    for (const dir of ['ahead', 'behind'] as const) {
      const t = oracle[dir];
      const s = sensor[dir];
      if (t && t.gapS < 1) {
        this.near++;
        if (s?.source === 'camera') this.seen++;
      }
      if (t && s?.source === 'camera') {
        this.ids++;
        if (s.code === t.code) {
          this.idsRight++;
          this.gapErr += Math.abs(s.gapS - t.gapS);
          this.gapN++;
        }
      }
    }

    for (const e of oracleEvents) if (COMPARED.has(e.type)) this.oracleEv.push({ type: e.type, at: now, matched: false });
    for (const e of sensorEvents) if (COMPARED.has(e.type)) this.sensorEv.push({ type: e.type, at: now, matched: false });
    for (const o of this.oracleEv) {
      if (o.matched) continue;
      const s = this.sensorEv.find((x) => !x.matched && x.type === o.type && Math.abs(x.at - o.at) <= MATCH_WINDOW_S);
      if (s) {
        o.matched = true;
        s.matched = true;
        this.agreed++;
        this.total++;
      }
    }
    // Anything older than the window without a partner is a disagreement.
    const expire = (list: Pending[]) =>
      list.filter((p) => {
        if (p.matched) return false;
        if (now - p.at > MATCH_WINDOW_S) {
          this.total++;
          return false;
        }
        return true;
      });
    this.oracleEv = expire(this.oracleEv);
    this.sensorEv = expire(this.sensorEv);
  }

  summary(): ScoreSummary {
    return {
      gapErrorS: this.gapN ? this.gapErr / this.gapN : null,
      gapSamples: this.gapN,
      seenRate: this.near ? this.seen / this.near : null,
      idRate: this.ids ? this.idsRight / this.ids : null,
      eventAgreement: this.total ? this.agreed / this.total : null,
      events: this.total,
    };
  }
}
