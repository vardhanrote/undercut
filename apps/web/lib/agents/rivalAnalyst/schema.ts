import { z } from 'zod';
import { CompoundSchema } from '@/lib/tactical/view';

/**
 * What the Rival Analyst may see: the public timing screen for the cars around us (position,
 * gap, tyre, stint length, stops, lap times) and the strategy model's prediction for each.
 * Never a rival's true tyre wear: real teams can't read other cars' data, and in sensor mode
 * the gaps to the cars either side come from the cameras.
 */
export const RivalSchema = z.object({
  code: z.string(),
  /** Negative ahead of us, positive behind (s). */
  gapS: z.number(),
  compound: CompoundSchema,
  tyreLaps: z.number(),
  stops: z.number().int(),
  /** Last lap minus best lap (s): a growing number means the tyres are going. null if unknown. */
  paceDropS: z.number().nullable(),
  /** predict_rival_pit: laps until the model expects it to box (1 = this lap), null = no stop. */
  modelPitInLaps: z.number().int().nullable(),
  modelCompound: CompoundSchema.nullable(),
  modelConfidence: z.number(),
});

export const RivalAnalystInputSchema = z.object({
  event: z.string(),
  lap: z.number().int(),
  totalLaps: z.number().int(),
  pitLossS: z.number(),
  rivals: z.array(RivalSchema),
});
export type RivalAnalystInput = z.infer<typeof RivalAnalystInputSchema>;

export const RivalPredictionSchema = z.object({
  code: z.string(),
  pitInLaps: z.number().int().min(1).max(30).nullable().describe('Laps until this rival boxes: 1 = this lap; null = no stop before the flag'),
  compound: CompoundSchema.nullable(),
  confidence: z.number().min(0).max(1),
});

export const RivalAnalystOutputSchema = z.object({
  predictions: z.array(RivalPredictionSchema).max(6),
  /**
   * The one rival move that matters to us now: a car close behind about to box (undercut
   * threat), or a car close ahead about to box (we may overcut it). null when neither.
   */
  watch: z
    .object({ code: z.string(), kind: z.enum(['undercut_threat', 'overcut_chance']) })
    .nullable(),
  summary: z.string().max(160).describe('One sentence for the engineer, who and when first'),
});
export type RivalAnalystOutput = z.infer<typeof RivalAnalystOutputSchema>;
