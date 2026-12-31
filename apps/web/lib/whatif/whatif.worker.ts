/// <reference lib="webworker" />
/**
 * What-If worker: rebuilds the race world from a lap snapshot and races it to the flag
 * twice, once with the player's real pit plan and once with the alternative, both with the
 * same pace-matched bot in the player's car. Off the main thread so the replay stays smooth.
 */
import { TRACKS, type TrackId } from '@undercut/data';
import { Track } from '@undercut/sim';
import { unpackWorld, type WorldSnapshot } from './pack';
import { calibrateGrip, runWhatIf, type PlannedPit, type WhatIfResult } from './run';

export interface WhatIfJob {
  id: number;
  snapshot: WorldSnapshot;
  asRaced: PlannedPit[];
  alt: PlannedPit[];
  /** The player's best clean lap: the bot is matched to it. */
  targetLapS: number;
}

export type WhatIfMessage =
  | { id: number; type: 'progress'; run: 'asRaced' | 'alt'; lap: number }
  | { id: number; type: 'done'; asRaced: WhatIfResult; alt: WhatIfResult; grip: number }
  | { id: number; type: 'error'; message: string };

const tracks = new Map<string, Track>();
const grips = new Map<string, number>();

self.onmessage = (e: MessageEvent<WhatIfJob>) => {
  const job = e.data;
  const post = (m: WhatIfMessage) => (self as unknown as Worker).postMessage(m);
  try {
    const id = job.snapshot.trackId as TrackId;
    let track = tracks.get(id);
    if (!track) {
      track = new Track(TRACKS[id]);
      tracks.set(id, track);
    }
    const first = unpackWorld(job.snapshot, track);
    const params = first.race.cars[0]!.params;
    const gripKey = `${id}:${job.targetLapS.toFixed(2)}:${JSON.stringify(params)}`;
    let grip = grips.get(gripKey);
    if (grip === undefined) {
      grip = calibrateGrip(track, params, job.targetLapS);
      grips.set(gripKey, grip);
    }
    const asRaced = runWhatIf(first, { plan: job.asRaced, grip, onLap: (lap) => post({ id: job.id, type: 'progress', run: 'asRaced', lap }) });
    const alt = runWhatIf(unpackWorld(job.snapshot, track), { plan: job.alt, grip, onLap: (lap) => post({ id: job.id, type: 'progress', run: 'alt', lap }) });
    post({ id: job.id, type: 'done', asRaced, alt, grip });
  } catch (err) {
    post({ id: job.id, type: 'error', message: err instanceof Error ? err.message : 'What-If failed' });
  }
};
