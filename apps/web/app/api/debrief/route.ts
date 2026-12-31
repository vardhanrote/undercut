import { z } from 'zod';
import { spendBudget } from '@/lib/agents/budget';
import { writeDebrief } from '@/lib/agents/debriefCoach/node';
import { DebriefSummarySchema } from '@/lib/agents/debriefCoach/schema';
import { NO_MODELS, createGateway } from '@/lib/agents/models';
import { traceCallbacks } from '@/lib/agents/tracing';

export const maxDuration = 30;

const RequestSchema = z.object({
  sessionId: z.string().min(8).max(64),
  summary: DebriefSummarySchema,
  ownKey: z.object({ provider: z.enum(['groq', 'gemini']), key: z.string().min(10).max(200) }).optional(),
});

/** POST the player's race summary; the debrief coach's report comes back (rule-based without keys or quota). */
export async function POST(req: Request) {
  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid debrief request' }, { status: 400 });
  const { sessionId, summary, ownKey } = parsed.data;
  const t0 = Date.now();
  const gateway = ownKey ? createGateway({ [ownKey.provider]: ownKey.key }) : createGateway();
  let ok = gateway.available;
  if (ok) {
    const ip = (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0]!.trim();
    ok = (await spendBudget(sessionId, ip, Boolean(ownKey))).ok;
  }
  const tracing = ok ? traceCallbacks({ sessionId, event: 'debrief', track: summary.track }) : null;
  const { report, source } = await writeDebrief(ok ? gateway : NO_MODELS, summary, tracing?.callbacks);
  await tracing?.flush();
  return Response.json({ report, source, ms: Date.now() - t0 });
}
