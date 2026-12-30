/** Race distances the player can pick. */
export const RACE_LENGTHS = [5, 10, 15] as const;
export type RaceLength = (typeof RACE_LENGTHS)[number];
export const DEFAULT_LAPS: RaceLength = 5;
/** @deprecated use the chosen race length; kept for the landing page copy. */
export const RACE_LAPS = DEFAULT_LAPS;
/**
 * Tyre wear multiplier, the same for every race length: a medium reaches its cliff after
 * about six laps, so 5 laps is flat out, 10 laps is a close call on a stop, 15 needs one.
 */
export const WEAR_SCALE = 4;

export function parseLaps(value: string | null | undefined): RaceLength {
  const n = Number(value);
  return (RACE_LENGTHS as readonly number[]).includes(n) ? (n as RaceLength) : DEFAULT_LAPS;
}
