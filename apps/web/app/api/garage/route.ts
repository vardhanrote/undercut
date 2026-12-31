import { redisFromEnv, spendBudget, spendGarageRun } from '@/lib/agents/budget';
import { NO_MODELS, createGateway } from '@/lib/agents/models';
import { buildGarage, garageInput, GARAGE_RECURSION_LIMIT, type GarageStateType } from '@/lib/agents/setupEngineer/node';
import { GarageRequestSchema } from '@/lib/agents/setupEngineer/schema';
import { LAPS_PER_RUN, SEEDS_PER_RUN, type ExperimentCache } from '@/lib/agents/setupEngineer/tools';
import { traceCallbacks } from '@/lib/agents/tracing';
import type { RunStats } from '@/lib/garage/stats';
import type { GarageStreamEvent } from '@/lib/garage/types';

/** Up to 13 test runs of about 2-4 s each, plus the model calls. */
export const maxDuration = 300;

const CACHE_TTL_S = 30 * 24 * 60 * 60;
const memory = new Map<string, RunStats>();

function experimentCache(): ExperimentCache {
  const redis = redisFromEnv();
  if (redis) {
    return {
      get: async (k) => (await redis.get<RunStats>(k)) ?? null,
      set: async (k, v) => {
        await redis.set(k, v, { ex: CACHE_TTL_S });
      },
    };
  }
  return {
    get: async (k) => memory.get(k) ?? null,
    set: async (k, v) => {
      if (memory.size > 2000) memory.clear();
      memory.set(k, v);
    },
  };
}

/**
 * POST a circuit and the driver's complaint; the Setup Engineer's session streams back as
 * server-sent events: each hypothesis, each experiment with the critic's verdict, the report.
 */
export async function POST(req: Request) {
  const parsed = GarageRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid garage request' }, { status: 400 });
  const { sessionId, trackId, complaint, budget, ownKey } = parsed.data;
  const ip = (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0]!.trim();

  const run = await spendGarageRun(sessionId, ip);
  if (!run.ok) {
    const message =
      run.reason === 'session' ? 'Three garage sessions per half hour. Try again in a little while.' : 'The garage is closed for today. Back tomorrow.';
    return Response.json({ error: message, reason: run.reason }, { status: 429 });
  }

  const t0 = Date.now();
  const gateway = ownKey ? createGateway({ [ownKey.provider]: ownKey.key }) : createGateway();
  let mode: 'agents' | 'basic' = gateway.available ? 'agents' : 'basic';
  let reason: 'no-keys' | 'session' | 'daily' | undefined = gateway.available ? undefined : 'no-keys';
  const spend = async () => {
    if (mode === 'basic') return false;
    const b = await spendBudget(sessionId, ip, Boolean(ownKey));
    if (!b.ok) {
      mode = 'basic';
      reason = b.reason;
    }
    return b.ok;
  };
  const tracing = gateway.available ? traceCallbacks({ sessionId, event: 'garage', track: trackId }) : null;
  const garage = buildGarage({ models: gateway.available ? gateway : NO_MODELS, spend, cache: experimentCache(), callbacks: tracing?.callbacks });

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: GarageStreamEvent) => controller.enqueue(enc.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      const input = garageInput(trackId, complaint, budget);
      send({ type: 'start', track: trackId, complaint, setup: input.base, seeds: SEEDS_PER_RUN, laps: LAPS_PER_RUN });
      try {
        const updates = await garage.stream(input, {
          streamMode: 'values',
          recursionLimit: GARAGE_RECURSION_LIMIT,
          callbacks: tracing?.callbacks,
          signal: req.signal,
        });
        let seen = 0;
        let pendingSent = false;
        for await (const s of updates as AsyncIterable<GarageStateType>) {
          for (; seen < (s.log?.length ?? 0); seen++) {
            send({ type: 'experiment', experiment: s.log[seen]!, best: s.best });
            pendingSent = false;
          }
          if (s.pending && !pendingSent) {
            pendingSent = true;
            send({ type: 'hypothesis', n: seen, change: s.pending.change, why: s.pending.why, expect: s.pending.expect, source: s.pending.source });
          } else if (!s.pending && !s.report && seen > 0) {
            send({ type: 'thinking', n: seen });
          }
          if (s.report) send({ type: 'report', report: s.report.report, source: s.report.source, gain: s.report.gain, best: s.best, base: s.base });
        }
      } catch (err) {
        if (!req.signal.aborted) send({ type: 'error', message: err instanceof Error ? err.message.slice(0, 200) : 'garage failed' });
      } finally {
        send({ type: 'done', mode, reason, ms: Date.now() - t0 });
        controller.close();
        await tracing?.flush();
      }
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive' },
  });
}
