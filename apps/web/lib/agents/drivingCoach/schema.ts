import { z } from 'zod';
import { CornerDeltaSchema } from '@/lib/tactical/view';

export const FixSchema = z.enum(['brake_later', 'brake_earlier', 'carry_speed', 'early_power']);

/** What the coach sees: the player's own last lap, corner by corner, and their long-term habits. */
export const DrivingCoachInputSchema = z.object({
  track: z.string(),
  lap: z.number().int(),
  /** The corners that lost the most time, worst first. */
  corners: z.array(CornerDeltaSchema).max(4),
  /** Habits remembered from earlier laps and visits. */
  driver: z.array(z.string()).max(3),
  /** The rule-based coach's pick, for reference. */
  ruleTip: z.object({ corner: z.string(), fix: FixSchema, amount: z.number(), text: z.string() }).nullable(),
});

export const DrivingCoachOutputSchema = z.object({
  tip: z
    .object({
      corner: z.string(),
      fix: FixSchema,
      /** Metres for brake fixes, km/h otherwise. */
      amount: z.number().min(0).max(60),
      /** The radio line: at most 15 words. */
      text: z.string().max(100),
    })
    .nullable(),
  summary: z.string().max(160),
});

export type DrivingCoachInput = z.infer<typeof DrivingCoachInputSchema>;
export type DrivingCoachOutput = z.infer<typeof DrivingCoachOutputSchema>;
