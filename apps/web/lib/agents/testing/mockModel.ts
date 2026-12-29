import type { ModelGateway, StructuredCall } from '../models';

/** A canned answer per agent (by runName): a value, an error, or a value after a delay. */
export type MockReply = unknown | Error | { delayMs: number; value: unknown };

/**
 * Test stand-in for the model gateway. Validates replies against the node's schema exactly
 * like the real gateway, and honours the node's timeout, so fallbacks can be tested.
 */
export function mockModel(replies: Record<string, MockReply>): ModelGateway & { calls: StructuredCall<unknown>[] } {
  const calls: StructuredCall<unknown>[] = [];
  return {
    available: true,
    calls,
    async structured<T>(call: StructuredCall<T>) {
      calls.push(call as StructuredCall<unknown>);
      const reply = replies[call.runName];
      if (reply === undefined) throw new Error(`no mock reply for ${call.runName}`);
      if (reply instanceof Error) throw reply;
      let value: unknown = reply;
      if (reply && typeof reply === 'object' && 'delayMs' in reply) {
        const r = reply as { delayMs: number; value: unknown };
        if (r.delayMs >= call.timeoutMs) {
          await new Promise((res) => setTimeout(res, 5));
          throw new Error('timeout');
        }
        await new Promise((res) => setTimeout(res, r.delayMs));
        value = r.value;
      }
      return { value: call.schema.parse(value), model: 'mock:test' };
    },
  };
}

export { NO_MODELS } from '../models';
