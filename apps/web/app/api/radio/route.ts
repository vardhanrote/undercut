import { z } from 'zod';
import { spendBudget } from '@/lib/agents/budget';
import { buildPitCrew } from '@/lib/agents/graph';
import { NO_MODELS, createGateway } from '@/lib/agents/models';
import { traceCallbacks } from '@/lib/agents/tracing';
import type { RadioOut, Thought } from '@/lib/agents/types';
import { TacticalEventSchema, TacticalViewSchema } from '@/lib/tactical/view';

export const maxDuration = 30;

const RequestSchema = z.object({
  sessionId: z.string().min(8).max(64),
  event: TacticalEventSchema,
  view: TacticalViewSchema,
  /** A visitor's own key: used for this request only, never stored or logged. */
  ownKey: z.object({ provider: z.enum(['groq', 'gemini']), key: z.string().min(10).max(200) }).optional(),
});

export type RadioStreamEvent =
  | { type: 'thought'; thought: Thought }
  | { type: 'radio'; radio: RadioOut }
  | { type: 'done'; mode: 'agents' | 'basic'; reason?: 'no-keys' | 'session' | 'daily'; remaining: number; ms: number };

/**
 * POST an event and the race view; the pit crew's thoughts and its radio message stream
 * back as server-sent events as each agent finishes.
 */
export async function POST(req: Request) {
  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid radio request' }, { status: 400 });
  const { sessionId, event, view, ownKey } = parsed.data;
  const t0 = Date.now();

  const gateway = ownKey ? createGateway({ [ownKey.provider]: ownKey.key }) : createGateway();
  let mode: 'agents' | 'basic' = 'agents';
  let reason: 'no-keys' | 'session' | 'daily' | undefined;
  let remaining = 0;
  if (!gateway.available) {
    mode = 'basic';
    reason = 'no-keys';
  } else {
    const ip = (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0]!.trim();
    const budget = await spendBudget(sessionId, ip, Boolean(ownKey));
    remaining = budget.remaining;
    if (!budget.ok) {
      mode = 'basic';
      reason = budget.reason;
    }
  }
  const crew = buildPitCrew(mode === 'agents' ? gateway : NO_MODELS);
  const tracing = mode === 'agents' ? traceCallbacks({ sessionId, event: event.type, track: view.trackId }) : null;

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: RadioStreamEvent) => controller.enqueue(enc.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      try {
        const updates = await crew.stream({ event, view }, { streamMode: 'updates', callbacks: tracing?.callbacks, signal: req.signal });
        for await (const chunk of updates) {
          for (const update of Object.values(chunk as Record<string, { thoughts?: Thought[]; radio?: RadioOut | null }>)) {
            for (const thought of update?.thoughts ?? []) send({ type: 'thought', thought });
            if (update?.radio) send({ type: 'radio', radio: update.radio });
          }
        }
      } catch {
        // The client falls back to its own basic engineer if no radio event arrived.
      } finally {
        send({ type: 'done', mode, reason, remaining, ms: Date.now() - t0 });
        controller.close();
        await tracing?.flush();
      }
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive' },
  });
}
