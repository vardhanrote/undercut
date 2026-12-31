import type { Incident } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import type { PerceptionSnapshot, SensorCar } from './perception';

/**
 * Sensor mode: what the pit crew knows when it races on the cameras instead of the game's
 * true state.
 *
 * - The car ahead and behind (who, gap, closing rate) come from the vision pipeline.
 * - Beyond camera range the public timing screen still gives a gap, as it would a real team.
 *   Inside camera range there is no fallback: if the cameras miss the car, the crew doesn't
 *   know it's there.
 * - Tyre compound and age of a rival come from the timing screen entry of the car the cameras
 *   identified (compounds are visible on TV and announced on timing screens).
 * - Track-limit strikes are the excursions track-seg saw, not race control's count.
 *
 * Pure: unit-tested, and also used to score sensor mode against the truth.
 */
export function sensorView(oracle: TacticalView, p: PerceptionSnapshot, cameraRangeS: number): TacticalView {
  const side = (car: SensorCar | null, truth: TacticalView['ahead'], dir: 'ahead' | 'behind'): TacticalView['ahead'] => {
    if (car) {
      // Identity: livery colour; if unsure, the next car in that direction on the timing screen.
      const code = car.code ?? truth?.code ?? neighbourCode(oracle, dir) ?? 'CAR';
      const entry = oracle.field.find((f) => f.code === code);
      return {
        code,
        gapS: Math.max(0, car.gapS),
        closingSPerLap: car.closingSPerLap,
        compound: entry?.compound ?? truth?.compound ?? 'medium',
        tyreLaps: entry?.tyreLaps ?? truth?.tyreLaps ?? 0,
        source: 'camera',
      };
    }
    if (truth && truth.gapS > cameraRangeS) return { ...truth, source: 'timing' };
    return null;
  };
  return {
    ...oracle,
    ahead: side(p.ahead, oracle.ahead, 'ahead'),
    behind: side(p.behind, oracle.behind, 'behind'),
    trackLimitStrikes: p.excursions,
  };
}

/** The code of the car one place ahead of / behind the player on the timing screen. */
function neighbourCode(v: TacticalView, dir: 'ahead' | 'behind'): string | null {
  const want = dir === 'ahead' ? v.position - 1 : v.position + 1;
  return v.field.find((f) => f.position === want)?.code ?? null;
}

/**
 * Incidents in sensor mode: race control's track-limit notes are replaced by the excursions the
 * cameras saw; everything else (contact, pit stops, the flag) the team would know anyway.
 */
export function sensorIncidents(raw: readonly Incident[], newExcursions: number, totalExcursions: number, corner: string): Incident[] {
  const out: Incident[] = raw.filter((i) => i.type !== 'trackLimits');
  for (let k = newExcursions - 1; k >= 0; k--) out.push({ type: 'trackLimits', strikes: totalExcursions - k, corner });
  return out;
}
