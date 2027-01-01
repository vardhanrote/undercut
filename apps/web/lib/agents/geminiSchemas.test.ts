import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toJsonSchema } from '@langchain/core/utils/json_schema';
import { DebriefReportSchema } from './debriefCoach/schema';
import { DrivingCoachOutputSchema } from './drivingCoach/schema';
import { EngineerOutputSchema } from './engineer/schema';
import { RivalAnalystOutputSchema } from './rivalAnalyst/schema';
import { GarageReportSchema, HypothesisSchema } from './setupEngineer/schema';
import { StewardOutputSchema } from './steward/schema';
import { StrategistOutputSchema } from './strategist/schema';
import { TyreEnergyOutputSchema } from './tyreEnergy/schema';

/**
 * Gemini's structured output rejects a JSON-schema type list (`"type": ["string", "null"]`,
 * what a bare `z.string().nullable()` becomes) with a 400, and the gateway quietly falls back
 * to Groq. A constrained nullable (`z.number().int().min(1).nullable()`) becomes `anyOf` and is
 * fine. Checked against the live API on 1 Jan 2027: every schema below was accepted.
 */
function typeLists(node: unknown, path = '$'): string[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => typeLists(n, `${path}[${i}]`));
  if (!node || typeof node !== 'object') return [];
  const here = Array.isArray((node as { type?: unknown }).type) ? [path] : [];
  return [...here, ...Object.entries(node).flatMap(([k, v]) => typeLists(v, `${path}.${k}`))];
}
const listsIn = (s: z.ZodType) => typeLists(toJsonSchema(s));

const OUTPUTS = { DebriefReportSchema, DrivingCoachOutputSchema, EngineerOutputSchema, RivalAnalystOutputSchema, HypothesisSchema, GarageReportSchema, StewardOutputSchema, StrategistOutputSchema, TyreEnergyOutputSchema };

describe('agent output schemas Gemini accepts', () => {
  it('the check catches what Gemini rejected and passes what it accepted', () => {
    expect(listsIn(z.object({ a: z.string().nullable() }))).not.toEqual([]);
    expect(listsIn(z.object({ b: z.number().nullable() }))).not.toEqual([]);
    expect(listsIn(z.object({ a: z.string().max(4).nullable() }))).toEqual([]);
  });

  for (const [name, schema] of Object.entries(OUTPUTS)) {
    it(`${name} has no type lists`, () => expect(listsIn(schema)).toEqual([]));
  }
});
