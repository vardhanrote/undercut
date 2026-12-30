import { z } from 'zod';
import { PrioritySchema } from '../types';

export const EngineerOutputSchema = z.object({
  say: z.boolean().describe('false when nothing is worth the driver hearing'),
  text: z.string().max(140).describe('The radio message: numbers first, at most 15 words'),
  priority: PrioritySchema,
});
export type EngineerOutput = z.infer<typeof EngineerOutputSchema>;
