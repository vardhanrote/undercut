import { computeFeatures } from '@/lib/tactical/features';
import type { ModelGateway } from '../models';
import type { CrewNode, CrewUpdate } from '../state';
import { RADIO_TIMEOUT_MS } from '../tyreEnergy/node';
import { ENGINEER_PROMPT_V3 } from './prompt';
import { EngineerOutputSchema } from './schema';
import { engineerFallback, raceFacts, route, words } from './tools';


/** Supervisor, first half: look at the event and pick the specialists. */
export const engineerRoute: CrewNode = async (state) => {
  const features = computeFeatures(state.view);
  const consult = route(state.event, state.view, features);
  return {
    features,
    consult,
    thoughts: [{ agent: 'engineer', text: consult.length ? `Asking ${consult.join(' and ')} about ${state.event.type}` : `Handling ${state.event.type} myself`, source: 'rules', ms: 0 }],
  };
};

/** Supervisor, second half: merge the specialists' views and decide what the driver hears. */
export function engineerSpeak(models: ModelGateway): CrewNode {
  return async (state, config): Promise<CrewUpdate> => {
    const t0 = Date.now();
    const { event, view, features, reports } = state;
    const draft = engineerFallback(event, view, features, reports);
    const mustBox = reports.strategist?.call === 'box_this_lap' && reports.strategist.compound ? reports.strategist.compound : null;
    let line = draft;
    let source = 'rules';
    if (models.available && draft) {
      try {
        const r = await models.structured({
          job: 'radio',
          schema: EngineerOutputSchema,
          system: ENGINEER_PROMPT_V3,
          user: JSON.stringify({
            event: { type: event.type, ...event.detail },
            facts: raceFacts(view, features),
            reports,
            draft: draft.text,
          }),
          timeoutMs: RADIO_TIMEOUT_MS,
          runName: 'engineer',
          callbacks: config?.callbacks,
        });
        const o = r.value;
        // Guard rails: short, keeps the box call, never quieter than the event.
        // More than three figures in one line reads as a data dump: keep the draft instead.
        const figures = o.text.match(/\d+(?:\.\d+)?/g)?.length ?? 0;
        const ok = words(o.text) <= 18 && figures <= 3 && (!mustBox || /box/i.test(o.text));
        if (ok) {
          // Priority is the tactical layer's call (deterministic), not the model's: a box call is
          // urgent, everything else keeps the event's priority.
          // The driver asked a question: always answer, even when the model would stay quiet.
          line = o.say ? { text: o.text.trim(), priority: mustBox ? 'urgent' : event.priority } : event.type === 'driverQuery' ? draft : null;
          source = r.model;
        }
      } catch {
        /* keep the draft */
      }
    }
    const radio = line ? { text: line.text, priority: line.priority, key: event.key, source: source === 'rules' ? ('basic' as const) : ('agent' as const), box: mustBox } : null;
    return {
      radio,
      thoughts: [{ agent: 'engineer', text: radio ? `Radio: "${radio.text}"` : 'Nothing worth saying', source, ms: Date.now() - t0 }],
    };
  };
}
