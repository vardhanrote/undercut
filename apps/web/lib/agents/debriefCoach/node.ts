import { debriefFallback } from '@/lib/coach/debrief';
import type { ModelGateway } from '../models';
import { STRATEGY_TIMEOUT_MS } from '../strategist/node';
import type { Callbacks } from '@langchain/core/callbacks/manager';
import { DEBRIEF_COACH_PROMPT_V1 } from './prompt';
import { DebriefReportSchema, type DebriefReport, type DebriefSummaryIn } from './schema';

/**
 * Debrief coach: the post-race report. Not on the radio path, so the reasoning model and the
 * 8 s budget; the rule-based report is the fallback. Guard rails keep the focus list to real corners.
 */
export async function writeDebrief(models: ModelGateway, s: DebriefSummaryIn, callbacks?: Callbacks): Promise<{ report: DebriefReport; source: string }> {
  const fallback = debriefFallback(s);
  if (!models.available || s.cleanLaps === 0) return { report: fallback, source: 'rules' };
  try {
    const r = await models.structured({
      job: 'reasoning',
      schema: DebriefReportSchema,
      system: DEBRIEF_COACH_PROMPT_V1,
      user: JSON.stringify(s),
      timeoutMs: STRATEGY_TIMEOUT_MS,
      runName: 'debriefCoach',
      callbacks,
    });
    const known = new Set(s.corners.map((c) => c.corner));
    const focus = r.value.focus.filter((c) => known.has(c));
    // Every corner the text names must exist: "Turn 12" in a 9-corner report means it invented one.
    const named = [...r.value.paragraphs.join(' ').matchAll(/Turn \d+[A-Z]?/g)].map((m) => m[0]);
    if (named.some((n) => !known.has(n) && ![...known].some((k) => k.startsWith(n)))) return { report: fallback, source: 'rules' };
    return { report: { ...r.value, focus }, source: r.model };
  } catch {
    return { report: fallback, source: 'rules' };
  }
}
