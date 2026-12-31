import { z } from 'zod';

const Code = z.string().min(2).max(4);
const PenaltySchema = z.enum(['no_further_action', 'warning', 'time_5s', 'time_10s', 'drive_through']);

const CarAtIncidentSchema = z.object({
  code: Code,
  speedKph: z.number(),
  movedTowardM: z.number(),
  offTrackBefore: z.boolean(),
  positionBefore: z.number().int(),
  positionAfter: z.number().int(),
  speedLossKph: z.number(),
  offTrackAfter: z.boolean(),
});

export const IncidentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('contact'),
    id: z.string().max(16),
    lap: z.number().int(),
    timeS: z.number(),
    corner: z.string().max(12).nullable(),
    closingKph: z.number(),
    layout: z.enum(['nose_to_tail', 'side_by_side']),
    gapAlongM: z.number(),
    front: CarAtIncidentSchema,
    rear: CarAtIncidentSchema,
  }),
  z.object({
    kind: z.literal('trackLimits'),
    id: z.string().max(16),
    lap: z.number().int(),
    timeS: z.number(),
    corner: z.string().max(12).nullable(),
    code: Code,
    strike: z.number().int().min(1),
    forcedOff: z.boolean(),
  }),
]);

export const StewardRequestSchema = z.object({
  sessionId: z.string().min(8).max(64),
  track: z.string().max(60),
  incidents: z.array(IncidentSchema).min(1).max(6),
  ownKey: z.object({ provider: z.enum(['groq', 'gemini']), key: z.string().min(10).max(200) }).optional(),
});

/** What the model returns: one ruling per incident. */
export const StewardOutputSchema = z.object({
  rulings: z
    .array(
      z.object({
        incidentId: z.string(),
        verdict: PenaltySchema,
        /** Driver code, or "none". Not nullable: Gemini's structured output rejects type lists. */
        guilty: z.string().max(4),
        articles: z.array(z.string()).min(1).max(3),
        reasoning: z.string().max(300),
      }),
    )
    .max(6),
});

export type StewardRequest = z.infer<typeof StewardRequestSchema>;
export type StewardOutput = z.infer<typeof StewardOutputSchema>;
