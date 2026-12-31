import { z } from 'zod';

const Tip = z.object({ corner: z.string(), fix: z.enum(['brake_later', 'brake_earlier', 'carry_speed', 'early_power']), amount: z.number(), lossS: z.number(), text: z.string().max(120) });

/** The player's race as the debrief sees it (lib/coach/debrief.ts builds it in the browser). */
export const DebriefSummarySchema = z.object({
  track: z.string().max(60),
  laps: z.array(z.object({ lap: z.number().int(), timeS: z.number(), valid: z.boolean() })).max(60),
  cleanLaps: z.number().int(),
  bestLapS: z.number().nullable(),
  corners: z
    .array(
      z.object({
        corner: z.string().max(12),
        kind: z.enum(['slow', 'medium', 'fast']),
        avgLossS: z.number(),
        bestLapLossS: z.number(),
        brakeEarlyM: z.number().nullable(),
        minSpeedDeltaKph: z.number(),
        exitSpeedDeltaKph: z.number(),
        tip: Tip.nullable(),
      }),
    )
    .max(16),
  position: z.number().int().nullable(),
  carCount: z.number().int(),
  driver: z.array(z.string().max(100)).max(3),
});

export const DebriefReportSchema = z.object({
  headline: z.string().max(70),
  /** Two or three short paragraphs. */
  paragraphs: z.array(z.string().max(320)).min(1).max(3),
  /** Corners to work on next time, worst first (names exactly as given). */
  focus: z.array(z.string()).max(3),
});

export type DebriefSummaryIn = z.infer<typeof DebriefSummarySchema>;
export type DebriefReport = z.infer<typeof DebriefReportSchema>;
