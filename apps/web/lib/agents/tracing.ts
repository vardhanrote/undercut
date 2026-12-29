/**
 * Server only. Langfuse traces for the pit crew: one trace per radio event, with a span for
 * every graph node and model call. Off unless LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY
 * are set. Spans go out through OpenTelemetry and are flushed before the function ends.
 */
import { CallbackHandler } from '@langfuse/langchain';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import type { Callbacks } from '@langchain/core/callbacks/manager';

let processor: LangfuseSpanProcessor | null = null;

function enabled() {
  return Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
}

function ensureProvider() {
  if (processor) return processor;
  // Serverless: export as soon as a span ends, so nothing waits in a batch when the function freezes.
  processor = new LangfuseSpanProcessor({ exportMode: 'immediate' });
  new NodeTracerProvider({ spanProcessors: [processor] }).register();
  return processor;
}

export function traceCallbacks(meta: { sessionId: string; event: string; track: string }): { callbacks: Callbacks; flush: () => Promise<void> } | null {
  if (!enabled()) return null;
  const p = ensureProvider();
  const handler = new CallbackHandler({
    sessionId: meta.sessionId,
    tags: ['pit-crew', meta.event, meta.track],
    traceMetadata: { event: meta.event, track: meta.track },
  });
  return { callbacks: [handler], flush: () => p.forceFlush().catch(() => undefined) };
}
