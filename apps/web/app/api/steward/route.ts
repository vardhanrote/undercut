import { spendBudget } from '@/lib/agents/budget';
import { NO_MODELS, createGateway } from '@/lib/agents/models';
import { geminiEmbedder, ruleOnIncidents } from '@/lib/agents/steward/node';
import { StewardRequestSchema } from '@/lib/agents/steward/schema';
import { traceCallbacks } from '@/lib/agents/tracing';

export const maxDuration = 30;

/** POST the race's incidents; the Steward's rulings come back (rule-based without keys or quota). */
export async function POST(req: Request) {
  const parsed = StewardRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid steward request' }, { status: 400 });
  const { sessionId, track, incidents, ownKey } = parsed.data;
  const t0 = Date.now();
  const gateway = ownKey ? createGateway({ [ownKey.provider]: ownKey.key }) : createGateway();
  let ok = gateway.available;
  if (ok) {
    const ip = (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0]!.trim();
    ok = (await spendBudget(sessionId, ip, Boolean(ownKey))).ok;
  }
  // Search embeds with the visitor's Gemini key if they gave one, else the server's; keywords without either.
  const embedKey = ownKey ? (ownKey.provider === 'gemini' ? ownKey.key : undefined) : process.env.GOOGLE_API_KEY;
  const tracing = ok ? traceCallbacks({ sessionId, event: 'steward', track }) : null;
  const result = await ruleOnIncidents(ok ? gateway : NO_MODELS, incidents, geminiEmbedder(embedKey), tracing?.callbacks);
  await tracing?.flush();
  return Response.json({ ...result, ms: Date.now() - t0 });
}
