import { computeFeatures } from '@/lib/tactical/features';
import type { TacticalView } from '@/lib/tactical/view';
import type { TyreEnergyInput, TyreEnergyOutput } from './schema';

type Mode = TyreEnergyOutput['energyMode'];

/** energy_plan: the mode a sensible engineer would ask for right now. */
export function energyPlan(v: TacticalView): { mode: Mode; why: string } {
  const store = v.energy.store;
  const fight = (v.ahead && v.ahead.gapS < 1) || (v.behind && v.behind.gapS < 1);
  if (store < 0.15) return { mode: 'harvest', why: 'battery under 15%' };
  if (fight && store > 0.3) return { mode: 'deploy', why: 'a car within a second' };
  if (!fight && store < 0.4) return { mode: 'harvest', why: 'clear air, recharge' };
  return { mode: 'balanced', why: 'no fight, battery healthy' };
}

/** tyre_forecast: life left and laps to the cliff on the current set. */
export function tyreForecast(v: TacticalView) {
  const f = computeFeatures(v);
  const lifePct = Math.round((1 - v.tyre.wear) * 100);
  const state: TyreEnergyOutput['tyre'] = v.tyre.wear >= v.tyre.cliff ? 'cliff' : f.lapsToCliff <= 3 ? 'fading' : lifePct > 85 ? 'fresh' : 'good';
  return { lifePct, lapsToCliff: Number(f.lapsToCliff.toFixed(1)), state, outlastsRace: f.lapsToCliff >= f.lapsLeft, lapsLeft: f.lapsLeft };
}

export function tyreEnergyInput(v: TacticalView, event: string): TyreEnergyInput {
  const t = tyreForecast(v);
  return {
    event,
    lapsLeft: t.lapsLeft,
    tyre: { compound: v.tyre.compound, lifePct: t.lifePct, laps: v.tyre.laps, lapsToCliff: t.lapsToCliff, outlastsRace: t.outlastsRace },
    energy: { storePct: Math.round(v.energy.store * 100), mode: v.energy.mode },
    ahead: v.ahead ? { code: v.ahead.code, gapS: Number(v.ahead.gapS.toFixed(1)) } : null,
    behind: v.behind ? { code: v.behind.code, gapS: Number(v.behind.gapS.toFixed(1)) } : null,
    suggestedMode: energyPlan(v).mode,
  };
}

export function tyreEnergyFallback(v: TacticalView): TyreEnergyOutput {
  const t = tyreForecast(v);
  const e = energyPlan(v);
  const tyreText = t.state === 'cliff' ? 'Tyres past the cliff' : t.outlastsRace ? `${t.lifePct}% tyre life, enough to the flag` : `${t.lapsToCliff} laps to the tyre cliff`;
  return { tyre: t.state, lapsToCliff: t.lapsToCliff, energyMode: e.mode, advice: `${tyreText}. ${cap(e.mode)}: ${e.why}.` };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
