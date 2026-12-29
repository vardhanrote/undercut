import type { ModelGateway } from '../models';
import type { CrewNode } from '../state';
import { TYRE_ENERGY_PROMPT_V1 } from './prompt';
import { TyreEnergyOutputSchema, type TyreEnergyOutput } from './schema';
import { tyreEnergyFallback, tyreEnergyInput } from './tools';

export const RADIO_TIMEOUT_MS = 2000;

export function tyreEnergyNode(models: ModelGateway): CrewNode {
  return async (state, config) => {
    const t0 = Date.now();
    let out: TyreEnergyOutput;
    let source = 'rules';
    if (models.available) {
      try {
        const r = await models.structured({
          job: 'radio',
          schema: TyreEnergyOutputSchema,
          system: TYRE_ENERGY_PROMPT_V1,
          user: JSON.stringify(tyreEnergyInput(state.view, state.event.type)),
          timeoutMs: RADIO_TIMEOUT_MS,
          runName: 'tyreEnergy',
          callbacks: config?.callbacks,
        });
        out = r.value;
        source = r.model;
      } catch {
        out = tyreEnergyFallback(state.view);
      }
    } else {
      out = tyreEnergyFallback(state.view);
    }
    return { reports: { tyreEnergy: out }, thoughts: [{ agent: 'tyreEnergy', text: out.advice, source, ms: Date.now() - t0 }] };
  };
}
