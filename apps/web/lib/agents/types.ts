import { z } from 'zod';
import { CompoundSchema } from '@/lib/tactical/view';

export const PrioritySchema = z.enum(['urgent', 'normal', 'info']);

/** One line in the pit-wall feed: what an agent concluded, and whether a model wrote it. */
export const ThoughtSchema = z.object({
  agent: z.enum(['engineer', 'strategist', 'tyreEnergy', 'rivalAnalyst', 'drivingCoach']),
  text: z.string(),
  /** "groq:<model>", "gemini:<model>", or "rules" for a fallback. */
  source: z.string(),
  ms: z.number(),
});
export type Thought = z.infer<typeof ThoughtSchema>;

export const RadioOutSchema = z.object({
  text: z.string(),
  priority: PrioritySchema,
  key: z.string(),
  source: z.enum(['agent', 'basic']),
  /** A box call the HUD can offer to pre-select. */
  box: CompoundSchema.nullable(),
});
export type RadioOut = z.infer<typeof RadioOutSchema>;
