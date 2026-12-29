import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createGateway, type ModelFactory } from './models';

const schema = z.object({ text: z.string() });
const call = { job: 'radio' as const, schema, system: 's', user: 'u', timeoutMs: 2000, runName: 'test' };

/** A factory whose models answer or fail by name, and records which were tried. */
function fakes(behaviour: Record<string, 'ok' | 'day' | 'minute' | 'boom'>) {
  const tried: string[] = [];
  const factory: ModelFactory = (_p, model) => ({
    withStructuredOutput: () => ({
      invoke: async () => {
        tried.push(model);
        const b = behaviour[model] ?? 'ok';
        if (b === 'day') throw new Error('429 Rate limit reached on requests per day (RPD): Limit 100, Used 100');
        if (b === 'minute') throw new Error('429 Rate limit reached on tokens per minute (TPM): Limit 8000');
        if (b === 'boom') throw new Error('500 server error');
        return { text: `from ${model}` };
      },
    }),
  });
  return { tried, factory };
}

const lists = { groq: ['g1', 'g2', 'g3'], gemini: ['m1', 'm2'] };

describe('model gateway rotation', () => {
  it('moves to the next model of the provider when one is out of daily quota', async () => {
    const { tried, factory } = fakes({ g1: 'day' });
    const gw = createGateway({ groq: 'k', gemini: 'k' }, { factory, models: lists });
    const r = await gw.structured(call);
    expect(r.model).toBe('groq:g2');
    expect(tried).toEqual(['g1', 'g2']);
  });

  it('skips a model that ran out of daily quota on later calls, until the next day', async () => {
    let now = Date.UTC(2026, 11, 30, 10);
    const { tried, factory } = fakes({ g1: 'day' });
    const gw = createGateway({ groq: 'k' }, { factory, models: lists, now: () => now });
    await gw.structured(call);
    await gw.structured(call);
    expect(tried).toEqual(['g1', 'g2', 'g2']);
    now = Date.UTC(2026, 11, 31, 0, 5);
    tried.length = 0;
    await gw.structured(call);
    expect(tried[0]).toBe('g1');
  });

  it('a per-minute limit benches the model for a minute only', async () => {
    let now = Date.UTC(2026, 11, 30, 10);
    const { tried, factory } = fakes({ g1: 'minute' });
    const gw = createGateway({ groq: 'k' }, { factory, models: lists, now: () => now });
    await gw.structured(call);
    now += 30_000;
    await gw.structured(call);
    now += 31_000;
    await gw.structured(call);
    expect(tried).toEqual(['g1', 'g2', 'g2', 'g1', 'g2']);
  });

  it('other errors do not bench the model', async () => {
    const { tried, factory } = fakes({ g1: 'boom' });
    const gw = createGateway({ groq: 'k' }, { factory, models: lists });
    await gw.structured(call);
    await gw.structured(call);
    expect(tried).toEqual(['g1', 'g2', 'g1', 'g2']);
  });

  it('falls through to the other provider when every model of the first is spent', async () => {
    const { factory } = fakes({ g1: 'day', g2: 'day', g3: 'day' });
    const gw = createGateway({ groq: 'k', gemini: 'k' }, { factory, models: lists });
    expect((await gw.structured(call)).model).toBe('gemini:m1');
  });

  it('throws when everything is spent, so the caller uses its fallback', async () => {
    const { factory } = fakes({ g1: 'day', g2: 'day', g3: 'day' });
    const gw = createGateway({ groq: 'k' }, { factory, models: lists });
    await expect(gw.structured(call)).rejects.toThrow(/per day/);
  });
});
