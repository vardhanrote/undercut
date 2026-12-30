import { z } from 'zod';
import { CompoundSchema } from '@/lib/tactical/view';

export const TyreEnergyInputSchema = z.object({
  event: z.string(),
  lapsLeft: z.number().int(),
  tyre: z.object({ compound: CompoundSchema, lifePct: z.number(), laps: z.number(), lapsToCliff: z.number(), outlastsRace: z.boolean() }),
  energy: z.object({ storePct: z.number(), mode: z.enum(['deploy', 'balanced', 'harvest']) }),
  ahead: z.object({ code: z.string(), gapS: z.number() }).nullable(),
  behind: z.object({ code: z.string(), gapS: z.number() }).nullable(),
  suggestedMode: z.enum(['deploy', 'balanced', 'harvest']),
});
export type TyreEnergyInput = z.infer<typeof TyreEnergyInputSchema>;

export const TyreEnergyOutputSchema = z.object({
  tyre: z.enum(['fresh', 'good', 'fading', 'cliff']),
  lapsToCliff: z.number().min(0),
  energyMode: z.enum(['deploy', 'balanced', 'harvest']).describe('Energy mode to run until the next update'),
  advice: z.string().max(160).describe('One sentence for the engineer, numbers first'),
});
export type TyreEnergyOutput = z.infer<typeof TyreEnergyOutputSchema>;
