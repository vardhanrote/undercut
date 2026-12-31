import { z } from 'zod';
import { SETUP_FIELD_IDS, type SetupField } from '@undercut/sim';

const FieldSchema = z.enum(SETUP_FIELD_IDS as [SetupField, ...SetupField[]]);

/** The setup engineer's next experiment: one change, and why. */
export const HypothesisSchema = z.object({
  field: FieldSchema.describe('the one setting to change'),
  to: z.number().describe('its new value, inside the range given'),
  why: z.string().max(220).describe('one sentence: what in the data points to this change'),
  expect: z.string().max(160).describe('one short sentence: what should happen to the lap and the balance'),
});
export type Hypothesis = z.infer<typeof HypothesisSchema>;

/** The final report: words only. The numbers on the setup sheet come from the experiments. */
export const GarageReportSchema = z.object({
  headline: z.string().max(90),
  paragraphs: z.array(z.string().max(420)).min(1).max(3),
});

export const GarageRequestSchema = z.object({
  sessionId: z.string().min(8).max(64),
  trackId: z.enum(['monza', 'bahrain']),
  complaint: z.string().trim().min(3).max(200),
  /** 4..12 experiments; the public demo uses 12. */
  budget: z.number().int().min(2).max(12).default(12),
  ownKey: z.object({ provider: z.enum(['groq', 'gemini']), key: z.string().min(10).max(200) }).optional(),
});
export type GarageRequest = z.infer<typeof GarageRequestSchema>;
