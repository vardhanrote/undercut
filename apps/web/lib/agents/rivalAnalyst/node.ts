import type { ModelGateway } from '../models';
import type { CrewNode } from '../state';
import { RADIO_TIMEOUT_MS } from '../tyreEnergy/node';
import { RIVAL_ANALYST_PROMPT_V1 } from './prompt';
import { RivalAnalystOutputSchema, type RivalAnalystOutput } from './schema';
import { rivalAnalystFallback, rivalAnalystInput, watchFor } from './tools';

/**
 * Rival Analyst: models what each nearby rival's strategist will do. Radio path, so the fast
 * model and the 2 s budget; the strategy model's predictions are the fallback.
 */
export function rivalAnalystNode(models: ModelGateway): CrewNode {
  return async (state, config) => {
    const t0 = Date.now();
    const input = rivalAnalystInput(state.view, state.event.type);
    let out: RivalAnalystOutput = rivalAnalystFallback(input);
    let source = 'rules';
    if (models.available && input.rivals.length > 0) {
      try {
        const r = await models.structured({
          job: 'radio',
          schema: RivalAnalystOutputSchema,
          system: RIVAL_ANALYST_PROMPT_V1,
          user: JSON.stringify(input),
          timeoutMs: RADIO_TIMEOUT_MS,
          runName: 'rivalAnalyst',
          callbacks: config?.callbacks,
        });
        // Guard rails: only rivals that are really there, and the watch flag recomputed from the
        // predictions (the gap rule is arithmetic, not judgement).
        const known = new Set(input.rivals.map((x) => x.code));
        const predictions = r.value.predictions.filter((p) => known.has(p.code));
        if (predictions.length > 0) {
          out = { predictions, watch: watchFor(input, predictions), summary: r.value.summary };
          source = r.model;
        }
      } catch {
        /* keep the model's predictions */
      }
    }
    return { reports: { rivalAnalyst: out }, thoughts: [{ agent: 'rivalAnalyst', text: out.summary, source, ms: Date.now() - t0 }] };
  };
}
