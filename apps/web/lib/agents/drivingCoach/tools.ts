import { coachTip, type CornerDelta } from '@/lib/coach/corners';
import type { TacticalView } from '@/lib/tactical/view';
import type { DrivingCoachInput, DrivingCoachOutput } from './schema';

/**
 * corner_delta: the last clean lap's corners against the reference lap, worst first. Own-car
 * telemetry only, so the same in sensor mode.
 */
export function drivingCoachInput(v: TacticalView): DrivingCoachInput {
  const c = v.coaching;
  const corners = c ? [...c.corners].sort((a, b) => b.lossS - a.lossS).slice(0, 4) : [];
  const tip = coachTip(corners as CornerDelta[]);
  return {
    track: v.trackName,
    lap: c?.lap ?? v.lap - 1,
    corners,
    driver: v.driver ?? [],
    ruleTip: tip ? { corner: tip.corner, fix: tip.fix, amount: tip.amount, text: tip.text } : null,
  };
}

export { coachingDue } from '@/lib/coach/corners';

export function drivingCoachFallback(input: DrivingCoachInput): DrivingCoachOutput {
  const t = input.ruleTip;
  if (!t) return { tip: null, summary: 'Clean lap: every corner within a tenth of the reference.' };
  const worst = input.corners[0]!;
  return { tip: t, summary: `${t.corner} costs ${worst.lossS.toFixed(1)} s. ${t.text}` };
}

const MAX_AMOUNT = { brake_later: 40, brake_earlier: 40, carry_speed: 30, early_power: 30 } as const;

/** Guard rails on the model's tip: a real corner, a sane amount, a short line that names the corner. */
export function checkTip(input: DrivingCoachInput, tip: DrivingCoachOutput['tip']): DrivingCoachOutput['tip'] {
  if (!tip) return null;
  if (!input.corners.some((c) => c.corner === tip.corner)) return null;
  if (tip.amount > MAX_AMOUNT[tip.fix]) return null;
  // Which corner and which fix is arithmetic on the deltas: the rules decide, the model words it.
  const rule = input.ruleTip;
  if (rule && (tip.corner !== rule.corner || tip.fix !== rule.fix || Math.abs(tip.amount - rule.amount) > 5)) return null;
  const words = tip.text.trim().split(/\s+/).length;
  if (words > 18 || !tip.text.includes(tip.corner)) return null;
  return tip;
}
