import { basicLine, type RadioLine } from '@/lib/tactical/basicEngineer';
import type { Features } from '@/lib/tactical/features';
import type { TacticalEvent } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import { coachingDue } from '@/lib/coach/corners';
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

/** The engineer's own rule-based line, informed by whatever the specialists said. */
export function engineerFallback(e: TacticalEvent, v: TacticalView, f: Features, reports: Reports): RadioLine | null {
  const s = reports.strategist;
  if (e.type === 'driverQuery') {
    if (e.detail.q === 'box' && s && !f.lastLap) {
      if (s.call === 'box_this_lap' && s.compound) return { text: `Yes. Box this lap for ${NAME[s.compound]}.`, priority: 'urgent' };
      if (s.call === 'box_soon' && s.compound && s.boxInLaps) return { text: `Not yet. Box in ${s.boxInLaps} for ${NAME[s.compound]}.`, priority: 'normal' };
      if (s.call === 'stay_out') return { text: 'Negative, stay out. Tyres have more in them.', priority: 'normal' };
    }
    if (e.detail.q === 'pace' && reports.drivingCoach?.tip) return { text: reports.drivingCoach.tip.text, priority: 'normal' };
    return basicLine(e, v, f);
  }
  if (s && s.call === 'box_this_lap' && s.compound) return { text: `Box, box. Box this lap for ${NAME[s.compound]}.`, priority: 'urgent' };
  if (s && s.call === 'box_soon' && s.compound && s.boxInLaps && (e.type === 'pitWindow' || e.type === 'cliffSoon')) {
    return { text: `Plan is box in ${s.boxInLaps} for ${NAME[s.compound]}. Tyres holding till then.`, priority: 'normal' };
  }
  if (s && s.call === 'stay_out' && e.type === 'rivalPitted') {
    return { text: `${e.detail.code} has boxed. We stay out, our pace is better.`, priority: 'normal' };
  }
  const r = reports.rivalAnalyst;
  // Only the move on the side the event is about: a car-behind event talks about the car behind.
  const onTopic =
    r?.watch &&
    (e.type === 'pitWindow' || (e.type === 'gapBehind' && r.watch.kind === 'undercut_threat') || (e.type === 'gapAhead' && r.watch.kind === 'overcut_chance'));
  if (r?.watch && onTopic) {
    const p = r.predictions.find((x) => x.code === r.watch!.code);
    const when = p?.pitInLaps === 1 ? 'this lap' : 'next lap';
    return r.watch.kind === 'undercut_threat'
      ? { text: `${r.watch.code} likely boxes ${when}. Watch the undercut.`, priority: 'normal' }
      : { text: `${r.watch.code} ahead likely boxes ${when}. Push for the overcut.`, priority: 'normal' };
  }
  const c = reports.drivingCoach;
  if (c?.tip && e.type === 'lap' && !f.lastLap) return { text: c.tip.text, priority: 'info' };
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
