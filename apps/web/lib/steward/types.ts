import type { Penalty } from '@undercut/data/sporting-code';

/** One car at the moment of an incident, from the race recording (the stewards' "TV feed"). */
export interface CarAtIncident {
  code: string;
  speedKph: number;
  /** Lateral movement towards the other car over the last 0.5 s (m); negative = away. */
  movedTowardM: number;
  /** All four wheels beyond the white line in the 2 s before the contact. */
  offTrackBefore: boolean;
  positionBefore: number;
  /** Position 5 s later. */
  positionAfter: number;
  /** Speed lost to the contact over the next 3 s, against the reference speed at each point (km/h). */
  speedLossKph: number;
  /** Left the track within 3 s after contact. */
  offTrackAfter: boolean;
}

export interface ContactIncident {
  kind: 'contact';
  id: string;
  lap: number;
  timeS: number;
  /** Nearest corner within 150 m, e.g. "Turn 1". */
  corner: string | null;
  closingKph: number;
  layout: 'nose_to_tail' | 'side_by_side';
  /** Distance along the track from the rear car to the car ahead (m, centre to centre). */
  gapAlongM: number;
  /** The car further along the track. */
  front: CarAtIncident;
  rear: CarAtIncident;
}

export interface TrackLimitsIncident {
  kind: 'trackLimits';
  id: string;
  lap: number;
  timeS: number;
  corner: string | null;
  code: string;
  /** Times beyond the limits so far this race, this one included. */
  strike: number;
  /** In contact with another car in the 2 s before. */
  forcedOff: boolean;
}

export type Incident = ContactIncident | TrackLimitsIncident;

export interface Ruling {
  incidentId: string;
  verdict: Penalty;
  /** The driver penalised or warned; null for no further action. */
  guilty: string | null;
  /** Articles of the sporting code relied on. */
  articles: string[];
  reasoning: string;
  /** "rules" or "<provider>:<model>". */
  source: string;
}
