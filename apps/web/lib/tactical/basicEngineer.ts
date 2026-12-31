import { coachTip, type CornerDelta } from '@/lib/coach/corners';
import type { Features } from './features';
import type { Priority, TacticalEvent } from './triggers';
import type { TacticalView } from './view';

export interface RadioLine {
  text: string;
  priority: Priority;
}

const TYRE: Record<string, string> = { soft: 'softs', medium: 'mediums', hard: 'hards' };
const g = (v: unknown) => Number(v ?? 0).toFixed(1);

/**
 * The rule-based "basic engineer": a short line for every event, numbers first, at most
 * 15 words. Used when no model is available, the quota is spent, or a call times out.
 */
/** Answers to the driver's questions from the facts alone (the basic engineer, and the agents' draft). */
export function answer(q: string, v: TacticalView, f: Features): RadioLine {
  const say = (text: string): RadioLine => ({ text, priority: 'normal' });
  switch (q) {
    case 'gap': {
      const a = v.ahead ? `${g(v.ahead.gapS)} to ${v.ahead.code} ahead` : 'nobody close ahead';
      const b = v.behind ? `${v.behind.code} ${g(v.behind.gapS)} behind` : 'clear behind';
      return say(`P${v.position}. ${cap(a)}, ${b}.`);
    }
    case 'tyres': {
      const name = TYRE[v.tyre.compound]!;
      if (f.lapsToCliff <= 0) return say(`${cap(name)} are past their best, ${Math.round(v.tyre.wear * 100)}% worn.`);
      return say(`${cap(name)}, ${v.tyre.laps} laps old. About ${Math.max(1, Math.round(f.lapsToCliff))} laps before they drop off.`);
    }
    case 'box': {
      const plan = f.strategy[0];
      if (f.lastLap || !plan) return say('No, stay out. Bring it home.');
      if (f.boxThisLap && plan.stops[0]) return say(`Yes. Box this lap for ${TYRE[plan.stops[0].compound]}.`);
      if (plan.stops.length === 0) return say('Negative, stay out. No stop is the fastest plan.');
      return say(`Not yet. Plan: ${plan.label.toLowerCase()}.`);
    }
    case 'pace': {
      const c = v.coaching;
      const tip = c && c.valid ? coachTip(c.corners as CornerDelta[]) : null;
      if (tip) return say(tip.text);
      if (c && !c.valid) return say('Last lap did not count. Keep it inside the white lines.');
      return say(v.lastLapS ? `Good lap, ${v.lastLapS.toFixed(1)}. Keep doing that.` : 'Give me a full lap and I will tell you.');
    }
    default:
      return say('Say again?');
  }
}

export function basicLine(e: TacticalEvent, v: TacticalView, f: Features): RadioLine | null {
  const d = e.detail;
  const say = (text: string, priority: Priority = e.priority): RadioLine => ({ text, priority });
  switch (e.type) {
    case 'driverQuery':
      return answer(String(d.q), v, f);
    case 'lap': {
      // A clean lap with time to find: the coach's tip beats the routine lap count.
      const c = v.coaching;
      const tip = c && c.valid && c.lap === v.lap - 1 && !f.lastLap ? coachTip(c.corners as CornerDelta[]) : null;
      if (tip) return say(tip.text, 'info');
      const left = f.lapsLeft;
      const gap = v.ahead ? `${g(v.ahead.gapS)} to ${v.ahead.code}` : 'clear air ahead';
      return say(`P${v.position}, ${left} ${left === 1 ? 'lap' : 'laps'} to go. ${cap(gap)}.`, 'info');
    }
    case 'finalLap':
      return v.behind && v.behind.gapS < 1.5
        ? say(`Final lap. ${v.behind.code} ${g(v.behind.gapS)} behind. Defend.`)
        : say('Final lap. Bring it home.');
    case 'cliffSoon':
      return say(`${g(d.lapsToCliff)} laps until the tyres drop off. Look after them.`);
    case 'pitWindow':
      return say(`Pit window open. Plan: ${String(d.plan ?? 'box soon').toLowerCase()}.`);
    case 'boxNow':
      return say(`Box, box. Box this lap for ${TYRE[String(d.compound)] ?? 'new tyres'}.`, 'urgent');
    case 'gapAhead':
      return say(`${d.code}, ${g(d.gap)} ahead. DRS range. Overtake mode is yours.`);
    case 'gapBehind':
      return say(`${d.code}, ${g(d.gap)} behind and closing. Cover the inside.`);
    case 'energyCritical':
      return say(`Battery ${Math.round(Number(d.store ?? 0) * 100)}%. Harvest for a lap.`);
    case 'contact':
      return say(`Contact with ${d.with}. Car looks fine, keep pushing.`, 'urgent');
    case 'trackLimits': {
      const n = Number(d.strikes ?? 1);
      if (n >= 3) return say(`Strike ${n} at ${d.corner}. Last warning, stay inside the lines.`, 'urgent');
      if (n === 2) return say(`Second track limits warning, ${d.corner}. Lap deleted.`);
      return say(`Track limits at ${d.corner}. Lap deleted.`);
    }
    case 'rivalPitted': {
      const rival = v.field.find((c) => c.code === d.code);
      const close = rival && rival.gapToPlayerS !== null && Math.abs(rival.gapToPlayerS) < 4;
      return say(`${d.code} has boxed for ${TYRE[String(d.compound)] ?? 'tyres'}.${close ? ' Watch the undercut.' : ''}`);
    }
    case 'pitIn':
      return null;
    case 'pitOut':
      return say(`Good stop. ${cap(TYRE[String(d.compound)] ?? 'tyres')} on, P${v.position}. Build the temperature.`);
    case 'start':
      return say('Lights out. Keep it clean into Turn 1.', 'info');
    case 'finish':
      return say(`Chequered flag. P${d.position}. ${Number(d.position) <= 3 ? 'Brilliant drive.' : 'Good work today.'}`);
    case 'gainedPlace':
      return say(`P${d.position}. Nice move. Keep it going.`, 'info');
    case 'lostPlace':
      return say(`P${d.position}. Lost one there. Get it back.`, 'info');
  }
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
