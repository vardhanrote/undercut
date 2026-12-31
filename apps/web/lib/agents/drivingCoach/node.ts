import type { ModelGateway } from '../models';
import type { CrewNode } from '../state';
import { RADIO_TIMEOUT_MS } from '../tyreEnergy/node';
import { DRIVING_COACH_PROMPT_V2 } from './prompt';
import { DrivingCoachOutputSchema, type DrivingCoachOutput } from './schema';
import { checkTip, drivingCoachFallback, drivingCoachInput } from './tools';

/**
 * Driving Coach: one tip per clean lap, from the corner deltas and the driver's habits. Radio
 * path (fast model, 2 s); the rule-based coach is the fallback.
 */
export function drivingCoachNode(models: ModelGateway): CrewNode {
  return async (state, config) => {
    const t0 = Date.now();
    const input = drivingCoachInput(state.view);
    let out: DrivingCoachOutput = drivingCoachFallback(input);
    let source = 'rules';
    if (models.available && input.ruleTip) {
      try {
        const r = await models.structured({
          job: 'radio',
          schema: DrivingCoachOutputSchema,
          system: DRIVING_COACH_PROMPT_V2,
          user: JSON.stringify(input),
          timeoutMs: RADIO_TIMEOUT_MS,
          runName: 'drivingCoach',
          callbacks: config?.callbacks,
        });
        const tip = checkTip(input, r.value.tip);
        if (tip) {
          out = { tip, summary: r.value.summary };
          source = r.model;
        }
      } catch {
        /* keep the rule-based tip */
      }
    }
    return { reports: { drivingCoach: out }, thoughts: [{ agent: 'drivingCoach', text: out.summary, source, ms: Date.now() - t0 }] };
  };
}
