import { z } from 'zod';

/**
 * What the pit crew is allowed to know about the race, built in the browser at 2 Hz and
 * sent with every event. Rival data here is what the timing screens show; in sensor mode
 * the car ahead and behind come from the vision pipeline instead (lib/vision/sensorView.ts).
 */
export const CompoundSchema = z.enum(['soft', 'medium', 'hard']);

const NeighbourSchema = z.object({
  code: z.string(),
  /** Seconds between the player and this car (always positive). */
  gapS: z.number(),
  /** Positive when the gap is shrinking (s per lap). */
  closingSPerLap: z.number(),
  compound: CompoundSchema,
  tyreLaps: z.number(),
  /** Sensor mode: whether this came from the cameras or the timing screen (beyond camera range). */
  source: z.enum(['camera', 'timing']).optional(),
});

export const FieldCarSchema = z.object({
  code: z.string(),
  position: z.number().int(),
  compound: CompoundSchema,
  tyreLaps: z.number(),
  stops: z.number().int(),
  inPit: z.boolean(),
  /** Gap to the player in seconds: negative ahead, positive behind. null if unknown. */
  gapToPlayerS: z.number().nullable(),
  /** Last and best lap on the timing screen (s), for spotting a rival's pace dropping off. */
  lastLapS: z.number().nullable().optional(),
  bestLapS: z.number().nullable().optional(),
});

/** corner_delta: one corner of the player's lap against the reference lap (own telemetry). */
export const CornerDeltaSchema = z.object({
  corner: z.string().max(12),
  kind: z.enum(['slow', 'medium', 'fast']),
  lossS: z.number(),
  brakeEarlyM: z.number().nullable(),
  minSpeedDeltaKph: z.number(),
  exitSpeedDeltaKph: z.number(),
});

export const TacticalViewSchema = z.object({
  trackId: z.string(),
  trackName: z.string(),
  /** Current lap (1-based) and race distance. */
  lap: z.number().int(),
  totalLaps: z.number().int(),
  position: z.number().int(),
  carCount: z.number().int(),
  raceTimeS: z.number(),
  tyre: z.object({
    compound: CompoundSchema,
    /** 0 = new, 1 = worn out. */
    wear: z.number(),
    laps: z.number(),
    /** Observed wear per lap on this set. */
    wearPerLap: z.number(),
    /** Wear at which this compound falls off the cliff. */
    cliff: z.number(),
  }),
  energy: z.object({ store: z.number(), mode: z.enum(['deploy', 'balanced', 'harvest']) }),
  ahead: NeighbourSchema.nullable(),
  behind: NeighbourSchema.nullable(),
  lastLapS: z.number().nullable(),
  bestLapS: z.number().nullable(),
  /** Estimated pace on new mediums, for strategy maths. */
  baseLapS: z.number(),
  pitLossS: z.number(),
  wearScale: z.number(),
  lapLengthM: z.number(),
  stops: z.number().int(),
  inPit: z.boolean(),
  boxRequested: CompoundSchema.nullable(),
  trackLimitStrikes: z.number().int(),
  field: z.array(FieldCarSchema),
  /** The player's last completed lap, corner by corner (Driving Coach). */
  coaching: z.object({ lap: z.number().int(), valid: z.boolean(), corners: z.array(CornerDeltaSchema).max(12) }).nullable().optional(),
  /** Habits remembered about this driver across laps and visits (driver profile). */
  driver: z.array(z.string().max(100)).max(3).optional(),
});

export type TacticalView = z.infer<typeof TacticalViewSchema>;
export type FieldCar = z.infer<typeof FieldCarSchema>;

/** A trigger event as sent to /api/radio (see triggers.ts for the producer). */
export const TacticalEventSchema = z.object({
  type: z.enum([
    'lap',
    'finalLap',
    'cliffSoon',
    'pitWindow',
    'boxNow',
    'gapAhead',
    'gapBehind',
    'energyCritical',
    'gainedPlace',
    'lostPlace',
    'contact',
    'trackLimits',
    'rivalPitted',
    'pitIn',
    'pitOut',
    'start',
    'finish',
    'driverQuery',
  ]),
  priority: z.enum(['urgent', 'normal', 'info']),
  key: z.string().max(80),
  at: z.number(),
  detail: z.record(z.string(), z.union([z.string().max(60), z.number()])),
});
