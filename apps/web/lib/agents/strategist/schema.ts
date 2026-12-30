import { z } from 'zod';
import { CompoundSchema } from '@/lib/tactical/view';

const StopSchema = z.object({ afterLap: z.number().int(), compound: CompoundSchema });

/** What the Strategist sees: the race situation and the strategy model's ranked plans. */
export const StrategistInputSchema = z.object({
  event: z.string(),
  lap: z.number().int(),
  totalLaps: z.number().int(),
  position: z.number().int(),
  tyre: z.object({ compound: CompoundSchema, wear: z.number(), laps: z.number(), lapsToCliff: z.number() }),
  pitLossS: z.number(),
  options: z.array(z.object({ label: z.string(), stops: z.array(StopSchema), deltaS: z.number() })),
  nearby: z.array(
    z.object({ code: z.string(), gapS: z.number(), compound: CompoundSchema, tyreLaps: z.number(), stops: z.number().int(), inPit: z.boolean() }),
  ),
});
export type StrategistInput = z.infer<typeof StrategistInputSchema>;

export const StrategistOutputSchema = z.object({
  call: z.enum(['stay_out', 'box_this_lap', 'box_soon']).describe('stay_out, box at the end of this lap, or box within a few laps'),
  compound: CompoundSchema.nullable().describe('Tyre to fit at the stop, or null when staying out'),
  boxInLaps: z.number().int().min(1).max(20).nullable().describe('Laps until the stop: 1 = this lap. null when staying out'),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(200).describe('One sentence, with the numbers that decided it'),
});
export type StrategistOutput = z.infer<typeof StrategistOutputSchema>;
