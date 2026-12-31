/**
 * The Race Engineer's routing (pure, browser-safe): which specialists a tactical event wakes.
 * Used by the pit-crew graph on the server and by the live system diagram on /engineering.
 */
import { coachingDue } from '@/lib/coach/corners';
import type { Features } from './features';
import type { TacticalEvent } from './triggers';
import type { TacticalView } from './view';

export type Specialist = 'strategist' | 'tyreEnergy' | 'rivalAnalyst' | 'drivingCoach';

/**
 * route(): which specialists to consult. Code, not a model call: it keeps the radio inside
 * its latency budget and spends the free quota only where a specialist adds something.
 */
export function route(e: TacticalEvent, v: TacticalView, f: Features): Specialist[] {
  const out = new Set<Specialist>();
  const strategyLive = !f.lastLap && !v.inPit;
  switch (e.type) {
    case 'boxNow':
      if (strategyLive) out.add('strategist');
      break;
    case 'pitWindow':
      if (strategyLive) {
        out.add('strategist');
        out.add('rivalAnalyst'); // who might undercut us, or be overcut, when we stop
      }
      break;
    case 'cliffSoon':
      out.add('tyreEnergy');
      if (strategyLive) out.add('strategist');
      break;
    case 'rivalPitted': {
      const rival = v.field.find((c) => c.code === e.detail.code);
      if (strategyLive && rival?.gapToPlayerS != null && Math.abs(rival.gapToPlayerS) < 6) out.add('strategist');
      if (strategyLive) out.add('rivalAnalyst');
      break;
    }
    case 'lap':
      out.add('tyreEnergy');
      if (coachingDue(v)) out.add('drivingCoach'); // one tip per clean lap
      if (strategyLive && (f.pitWindowOpen || f.cliffSoon)) out.add('strategist');
      break;
    case 'gapAhead':
    case 'gapBehind':
      out.add('tyreEnergy');
      if (strategyLive) out.add('rivalAnalyst'); // a close car about to box changes the fight
      break;
    case 'driverQuery':
      // The driver asked: consult whoever knows the answer.
      if (e.detail.q === 'tyres') out.add('tyreEnergy');
      if (e.detail.q === 'box' && strategyLive) {
        out.add('strategist');
        out.add('tyreEnergy');
      }
      if (e.detail.q === 'gap' && strategyLive) out.add('rivalAnalyst');
      if (e.detail.q === 'pace' && v.coaching?.valid) out.add('drivingCoach');
      break;
    case 'energyCritical':
    case 'pitOut':
    case 'finalLap':
      out.add('tyreEnergy');
      break;
    default:
      break;
  }
  return [...out];
}
