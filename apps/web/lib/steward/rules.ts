import { ARTICLE_BY_ID, type Penalty } from '@undercut/data/sporting-code';
import type { CarAtIncident, ContactIncident, Incident, Ruling } from './types';

/** The rear car's nose is level with the front car's mirrors (art. 2.3) within this gap (m, centre to centre). */
export const ALONGSIDE_M = 2.5;
/** Lateral movement towards the other car (m in 0.5 s) that counts as moving into it. */
const MOVED_M = 0.5;
/** Closing speed of a heavy impact (art. 2.2). */
const HEAVY_KPH = 30;
/** Below this, contact with no consequence is not worth a warning. */
const LIGHT_KPH = 12;

/** Art. 1.3: did the contact cost this car? */
function consequence(victim: CarAtIncident): boolean {
  return victim.positionAfter > victim.positionBefore || victim.offTrackAfter || victim.speedLossKph >= 40;
}

function severity(c: ContactIncident, victim: CarAtIncident): Penalty {
  if (consequence(victim)) return c.closingKph >= HEAVY_KPH ? 'time_10s' : 'time_5s';
  return c.closingKph >= LIGHT_KPH ? 'warning' : 'no_further_action';
}

function verdict(id: string, guilty: CarAtIncident | null, penalty: Penalty, articles: string[], reasoning: string): Omit<Ruling, 'source'> {
  return { incidentId: id, verdict: penalty, guilty: penalty === 'no_further_action' ? null : guilty?.code ?? null, articles, reasoning };
}

/** The rule-based steward: the fallback, and the reference the model's ruling is checked against. */
export function ruleOn(i: Incident): Omit<Ruling, 'source'> & { source: 'rules' } {
  return { ...ruleOnInner(i), source: 'rules' };
}

function ruleOnInner(i: Incident): Omit<Ruling, 'source'> {
  if (i.kind === 'trackLimits') {
    if (i.forcedOff) return verdict(i.id, null, 'no_further_action', ['3.4', '1.2'], `${i.code} left the track after contact with another car, so no penalty applies.`);
    if (i.strike >= 4) return verdict(i.id, { code: i.code } as CarAtIncident, 'time_5s', ['3.4'], `${i.code} went beyond the track limits for the ${ordinal(i.strike)} time, after the warning.`);
    return verdict(i.id, { code: i.code } as CarAtIncident, 'warning', ['3.3'], `${i.code} went beyond the track limits for the third time and is shown the warning flag.`);
  }
  const { front, rear } = i;
  const other = (c: CarAtIncident) => (c === front ? rear : front);

  // Art. 2.6: coming back onto the track into another car outweighs everything else.
  const rejoiner = front.offTrackBefore !== rear.offTrackBefore ? (front.offTrackBefore ? front : rear) : null;
  if (rejoiner) {
    const p = severity(i, other(rejoiner));
    return verdict(i.id, rejoiner, p === 'no_further_action' ? 'warning' : p, ['2.6', '2.2'], `${rejoiner.code} rejoined the track from beyond the white line into the path of ${other(rejoiner).code}.`);
  }

  if (i.layout === 'nose_to_tail') {
    const p = severity(i, front);
    return verdict(i.id, rear, p, ['2.1', '2.2', '1.3'], `${rear.code} ran into the back of ${front.code} at ${Math.round(i.closingKph)} km/h closing speed${consequence(front) ? `, which cost ${front.code}` : ', with no lasting effect'}.`);
  }

  const alongside = i.gapAlongM <= ALONGSIDE_M;
  const moved = (c: CarAtIncident) => c.movedTowardM >= MOVED_M && c.movedTowardM >= other(c).movedTowardM + 0.3;
  const mover = moved(front) ? front : moved(rear) ? rear : null;
  if (mover === front && alongside) {
    return verdict(i.id, front, severity(i, rear), ['2.4', '2.2'], `${front.code} moved ${mover.movedTowardM.toFixed(1)} m towards ${rear.code}, who was already alongside.`);
  }
  if (!alongside && (mover === rear || i.corner)) {
    return verdict(i.id, rear, severity(i, front), ['2.3', '2.2'], `${rear.code} was ${i.gapAlongM.toFixed(1)} m behind, not level with ${front.code}'s mirrors, when they touched${i.corner ? ` at ${i.corner}` : ''}.`);
  }
  if (mover === rear) {
    return verdict(i.id, rear, severity(i, front), ['2.4', '2.2'], `${rear.code} moved ${mover.movedTowardM.toFixed(1)} m towards ${front.code}, who was alongside.`);
  }
  return verdict(i.id, null, 'no_further_action', ['1.2'], `${front.code} and ${rear.code} were side by side with a proper overlap and neither moved into the other.`);
}

/** Guard rail: every cited article exists, and at least one of them allows the penalty given. */
export function rulingAllowed(r: Pick<Ruling, 'verdict' | 'articles'>): boolean {
  if (!r.articles.length || r.articles.some((id) => !ARTICLE_BY_ID.has(id))) return false;
  if (r.verdict === 'no_further_action') return true;
  return r.articles.some((id) => ARTICLE_BY_ID.get(id)!.penalties.includes(r.verdict));
}

export function ordinal(n: number): string {
  return `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
}
