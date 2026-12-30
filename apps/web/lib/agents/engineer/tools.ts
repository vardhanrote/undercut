import { basicLine, type RadioLine } from '@/lib/tactical/basicEngineer';
import type { Features } from '@/lib/tactical/features';
import type { TacticalEvent } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import type { Reports, Specialist } from '../state';

const NAME = { soft: 'softs', medium: 'mediums', hard: 'hards' } as const;

/**
 * route(): which specialists to consult. Code, not a model call: it keeps the radio inside
 * its latency budget and spends the free quota only where a specialist adds something.
 */
export function route(e: TacticalEvent, v: TacticalView, f: Features): Specialist[] {
  const out = new Set<Specialist>();
  const strategyLive = !f.lastLap && !v.inPit;
  switch (e.type) {
    case 'boxNow':
    case 'pitWindow':
      if (strategyLive) out.add('strategist');
      break;
    case 'cliffSoon':
      out.add('tyreEnergy');
      if (strategyLive) out.add('strategist');
      break;
    case 'rivalPitted': {
      const rival = v.field.find((c) => c.code === e.detail.code);
      if (strategyLive && rival?.gapToPlayerS != null && Math.abs(rival.gapToPlayerS) < 6) out.add('strategist');
      break;
    }
    case 'lap':
      out.add('tyreEnergy');
      if (strategyLive && (f.pitWindowOpen || f.cliffSoon)) out.add('strategist');
      break;
    case 'gapAhead':
    case 'gapBehind':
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

/** The engineer's own rule-based line, informed by whatever the specialists said. */
export function engineerFallback(e: TacticalEvent, v: TacticalView, f: Features, reports: Reports): RadioLine | null {
  const s = reports.strategist;
  if (s && s.call === 'box_this_lap' && s.compound) return { text: `Box, box. Box this lap for ${NAME[s.compound]}.`, priority: 'urgent' };
  if (s && s.call === 'box_soon' && s.compound && s.boxInLaps && (e.type === 'pitWindow' || e.type === 'cliffSoon')) {
    return { text: `Plan is box in ${s.boxInLaps} for ${NAME[s.compound]}. Tyres holding till then.`, priority: 'normal' };
  }
  if (s && s.call === 'stay_out' && e.type === 'rivalPitted') {
    return { text: `${e.detail.code} has boxed. We stay out, our pace is better.`, priority: 'normal' };
  }
  const t = reports.tyreEnergy;
  if (t && e.type === 'energyCritical') return { text: `Battery ${Math.round(v.energy.store * 100)}%. ${t.energyMode === 'harvest' ? 'Harvest' : 'Balanced'} mode please.`, priority: 'normal' };
  return basicLine(e, v, f);
}

export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

const one = (x: number) => x.toFixed(1);

/**
 * The race situation as short plain sentences. Models misread raw fields (a gap ahead read
 * as a gap behind, tyre age read as tyre life), so the engineer gets facts it can't flip.
 */
export function raceFacts(v: TacticalView, f: Features): string[] {
  const left = v.totalLaps - v.lap + 1;
  const facts = [`Lap ${v.lap} of ${v.totalLaps} (${left} to go). We are P${v.position} of ${v.carCount}.`];
  if (v.ahead) facts.push(`Car ahead: ${v.ahead.code}, ${one(v.ahead.gapS)} s in front of us${v.ahead.closingSPerLap > 0.05 ? `, we are catching ${one(v.ahead.closingSPerLap)} s a lap` : ''}.`);
  else facts.push('Nobody ahead of us: clear air.');
  if (v.behind) facts.push(`Car behind: ${v.behind.code}, ${one(v.behind.gapS)} s behind us${v.behind.closingSPerLap > 0.05 ? `, closing ${one(v.behind.closingSPerLap)} s a lap` : ''}.`);
  const cliff = f.lapsToCliff >= 0.5 ? `about ${Math.round(f.lapsToCliff)} laps left before the cliff` : 'past the cliff, grip falling away';
  facts.push(`Our tyres: ${v.tyre.compound}, ${v.tyre.laps} laps old, ${cliff}.`);
  facts.push(`Battery ${Math.round(v.energy.store * 100)}%, mode ${v.energy.mode}.`);
  return facts;
}
