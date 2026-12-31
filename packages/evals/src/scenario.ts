import type { Penalty } from '@undercut/data/sporting-code';
import type { CarAtIncident, ContactIncident, Incident } from '@/lib/steward/types';
import type { Reports } from '@/lib/agents/state';
import type { Priority, TacticalEvent, TacticalEventType } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';

type Compound = TacticalView['tyre']['compound'];

/** What the radio line must (or must not) do. Every check is programmatic. */
export interface EngineerExpect {
  /** must: a line is required. never: silence is the right call. may: either. */
  say: 'must' | 'may' | 'never';
  /** Driver codes the line must name. */
  mention?: string[];
  /** The line must say "Box" and this tyre. */
  box?: Compound;
  /** The line must not tell the driver to box (a false box call costs a pit stop). */
  noBox?: boolean;
  /** Lowest acceptable priority. */
  minPriority?: Priority;
  /** Exact priority, when it matters. */
  priority?: Priority;
  /** At least one of these words (case-insensitive) must appear. */
  anyOf?: string[];
}

export interface EngineerScenario {
  id: string;
  /** Why the expected answer is right: the race logic, with the numbers. */
  why: string;
  event: { type: TacticalEventType; priority: Priority; detail?: TacticalEvent['detail'] };
  view: TacticalView;
  /**
   * Fixed specialist reports: when given, only the engineer runs, so the scenario tests its
   * wording, not the strategist's decision. Without them the whole crew runs.
   */
  reports?: Reports;
  expect: EngineerExpect;
}

export const defineScenario = (s: EngineerScenario) => s;

/**
 * A mid-race Monza situation to start from: P5 of 8, lap 5 of 10, mediums 4 laps old,
 * VAR 2.1 s ahead, OKO 3.4 s behind, nothing urgent. Scenarios override what they test.
 */
export function makeView(over: Partial<TacticalView> = {}): TacticalView {
  const base: TacticalView = {
    trackId: 'monza',
    trackName: 'Autodromo Nazionale Monza',
    lap: 5,
    totalLaps: 10,
    position: 5,
    carCount: 8,
    raceTimeS: 500,
    tyre: { compound: 'medium', wear: 0.3, laps: 4, wearPerLap: 0.075, cliff: 0.75 },
    energy: { store: 0.7, mode: 'balanced' },
    ahead: { code: 'VAR', gapS: 2.1, closingSPerLap: 0.1, compound: 'soft', tyreLaps: 4 },
    behind: { code: 'OKO', gapS: 3.4, closingSPerLap: 0, compound: 'hard', tyreLaps: 4 },
    lastLapS: 99.5,
    bestLapS: 98.9,
    baseLapS: 98.4,
    pitLossS: 25.4,
    wearScale: 4,
    lapLengthM: 5762,
    stops: 0,
    inPit: false,
    boxRequested: null,
    trackLimitStrikes: 0,
    field: [
      { code: 'FER', position: 1, compound: 'hard', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: -9.8 },
      { code: 'MOR', position: 2, compound: 'medium', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: -6.5 },
      { code: 'LIN', position: 3, compound: 'soft', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: -4.2 },
      { code: 'VAR', position: 4, compound: 'soft', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: -2.1 },
      { code: 'YOU', position: 5, compound: 'medium', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: 0 },
      { code: 'OKO', position: 6, compound: 'hard', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: 3.4 },
      { code: 'ACH', position: 7, compound: 'hard', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: 7.9 },
      { code: 'BRA', position: 8, compound: 'medium', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: 12.3 },
    ],
  };
  return { ...base, ...over };
}

/** Rival Analyst scenarios: the prediction and watch flag are checked in code. */
export interface RivalExpect {
  /** The rival move the analyst must flag, or null for none. */
  watch: { code: string; kind: 'undercut_threat' | 'overcut_chance' } | null;
  /** Per-rival expectations: box within N laps, or no stop (null or more than `noStopBefore` laps). */
  rivals?: { code: string; pitWithin?: number; noStopBefore?: number }[];
  /** Codes that must not appear in the predictions (not nearby, or not on the timing screen). */
  absent?: string[];
}

export interface RivalScenario {
  id: string;
  why: string;
  event: { type: TacticalEventType; priority: Priority; detail?: TacticalEvent['detail'] };
  view: TacticalView;
  expect: RivalExpect;
}

export const defineRivalScenario = (s: RivalScenario) => s;

/** Driving Coach scenarios: the tip (corner, fix, amount) is checked in code. */
export interface CoachExpect {
  /** null: a clean lap, no tip. */
  tip: { corner: string; fix: 'brake_later' | 'brake_earlier' | 'carry_speed' | 'early_power'; amount?: [number, number] } | null;
}

export interface CoachScenario {
  id: string;
  why: string;
  view: TacticalView;
  expect: CoachExpect;
}

export const defineCoachScenario = (s: CoachScenario) => s;

type Corner = NonNullable<TacticalView['coaching']>['corners'][number];
/** A Monza lap's corners, all within a tenth of the reference unless overridden. */
export function monzaLap(over: Record<string, Partial<Corner>> = {}): Corner[] {
  const base: Corner[] = [
    { corner: 'Turn 1', kind: 'slow', lossS: 0.06, brakeEarlyM: 3, minSpeedDeltaKph: -1, exitSpeedDeltaKph: -1 },
    { corner: 'Turn 4', kind: 'slow', lossS: 0.05, brakeEarlyM: 2, minSpeedDeltaKph: -1, exitSpeedDeltaKph: 0 },
    { corner: 'Turn 6', kind: 'medium', lossS: 0.03, brakeEarlyM: 1, minSpeedDeltaKph: -2, exitSpeedDeltaKph: -1 },
    { corner: 'Turn 7', kind: 'medium', lossS: 0.04, brakeEarlyM: 0, minSpeedDeltaKph: -2, exitSpeedDeltaKph: -1 },
    { corner: 'Turn 8', kind: 'medium', lossS: 0.07, brakeEarlyM: 4, minSpeedDeltaKph: -2, exitSpeedDeltaKph: -2 },
    { corner: 'Turn 10', kind: 'medium', lossS: 0.02, brakeEarlyM: null, minSpeedDeltaKph: -1, exitSpeedDeltaKph: 0 },
    { corner: 'Turn 11', kind: 'medium', lossS: 0.05, brakeEarlyM: 2, minSpeedDeltaKph: -1, exitSpeedDeltaKph: -1 },
  ];
  return base.map((c) => ({ ...c, ...(over[c.corner] ?? {}) }));
}

/** Steward scenarios: the verdict, who is penalised and the article cited are checked in code. */
export interface StewardExpect {
  /** Acceptable verdicts, each with who must be named (null for no further action). */
  accept: { verdict: Penalty; guilty: string | null }[];
  /** The ruling must cite at least one of these; retrieval is scored on finding all of them. */
  articles: string[];
}

export interface StewardScenario {
  id: string;
  why: string;
  incident: Incident;
  expect: StewardExpect;
}

export const defineStewardScenario = (s: StewardScenario) => s;

/** A car at an incident: ordinary unless overridden. */
export function atIncident(code: string, over: Partial<CarAtIncident> = {}): CarAtIncident {
  return { code, speedKph: 180, movedTowardM: 0, offTrackBefore: false, positionBefore: 4, positionAfter: 4, speedLossKph: 0, offTrackAfter: false, ...over };
}

export function contactAt(over: Partial<ContactIncident>): ContactIncident {
  return { kind: 'contact', id: 'c1', lap: 3, timeS: 300, corner: 'Turn 1', closingKph: 20, layout: 'nose_to_tail', gapAlongM: 5, front: atIncident('FER'), rear: atIncident('YOU', { positionBefore: 5, positionAfter: 5 }), ...over };
}
