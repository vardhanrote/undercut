import type { ModelGateway } from '../models';
import type { CrewNode } from '../state';
import { STRATEGIST_PROMPT_V1 } from './prompt';
import { StrategistOutputSchema, type StrategistOutput } from './schema';
import { strategistFallback, strategistInput } from './tools';

export const STRATEGY_TIMEOUT_MS = 8000;
/** An urgent call cannot wait for deep reasoning. */
export const URGENT_STRATEGY_TIMEOUT_MS = 3000;

export function describeStrategy(o: StrategistOutput): string {
  const what = o.call === 'stay_out' ? 'Stay out' : o.call === 'box_this_lap' ? `Box this lap for ${o.compound}s` : `Box in ${o.boxInLaps} for ${o.compound}s`;
  return `${what} (${Math.round(o.confidence * 100)}%). ${o.reason}`;
}

export function strategistNode(models: ModelGateway): CrewNode {
  return async (state, config) => {
    const t0 = Date.now();
    const input = strategistInput(state.view, state.event.type);
    let out: StrategistOutput;
    let source = 'rules';
    if (models.available) {
      try {
        const r = await models.structured({
          job: 'reasoning',
          schema: StrategistOutputSchema,
          system: STRATEGIST_PROMPT_V1,
          user: JSON.stringify(input),
          timeoutMs: state.event.priority === 'urgent' ? URGENT_STRATEGY_TIMEOUT_MS : STRATEGY_TIMEOUT_MS,
          runName: 'strategist',
          callbacks: config?.callbacks,
        });
        out = sanitise(r.value, input.lap >= input.totalLaps);
        source = r.model;
      } catch {
        out = strategistFallback(input);
      }
    } else {
      out = strategistFallback(input);
    }
    return { reports: { strategist: out }, thoughts: [{ agent: 'strategist', text: describeStrategy(out), source, ms: Date.now() - t0 }] };
  };
}

/** A model may not box on the last lap or box without a tyre. */
function sanitise(o: StrategistOutput, lastLap: boolean): StrategistOutput {
  if (o.call !== 'stay_out' && (lastLap || !o.compound)) return { ...o, call: 'stay_out', compound: null, boxInLaps: null };
  if (o.call === 'box_this_lap') return { ...o, boxInLaps: 1 };
  return o;
}
