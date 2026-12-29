import type { TrackData } from '@undercut/data';

export interface MapGeometry {
  /** Points in SVG space (y down), rotated the way broadcasters show the circuit. */
  points: [number, number][];
  path: string;
  viewBox: string;
  width: number;
  height: number;
}

/**
 * Plan-view outline of a circuit for SVG maps. Applies the circuit's display rotation
 * (from MultiViewer) and fits the result into a box with `pad` units of margin.
 */
export function mapGeometry(track: TrackData, size = 1000, pad = 40, every = 2): MapGeometry {
  const a = (track.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const raw: [number, number][] = [];
  for (let i = 0; i < track.points.length; i += every) {
    const [x, y] = track.points[i]!;
    const rx = x * cos + y * sin;
    const ry = -x * sin + y * cos;
    raw.push([rx, -ry]);
  }
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const scale = (size - 2 * pad) / Math.max(spanX, spanY);
  const width = spanX * scale + 2 * pad;
  const height = spanY * scale + 2 * pad;
  const points = raw.map(([x, y]) => [
    +((x - minX) * scale + pad).toFixed(1),
    +((y - minY) * scale + pad).toFixed(1),
  ]) as [number, number][];
  const path = `M${points.map((p) => p.join(',')).join('L')}Z`;
  return { points, path, viewBox: `0 0 ${width.toFixed(0)} ${height.toFixed(0)}`, width, height };
}

export interface LapReplay {
  lapTime: number;
  /** Elapsed time at each reference sample (every reference.stepM metres). */
  times: number[];
  /** Distance at each reference sample. */
  distances: number[];
  speedKph: number[];
  /** Time at which each sector ends. */
  sectorTimes: [number, number, number];
}

/** Rebuild the time-distance profile of the real reference lap from its speed trace. */
export function lapReplay(track: TrackData): LapReplay {
  const { speedKph, stepM, lapTimeS } = track.reference;
  const times = [0];
  for (let k = 1; k < speedKph.length; k++) {
    const v = Math.max(5, ((speedKph[k - 1]! + speedKph[k]!) / 2) / 3.6);
    times.push(times[k - 1]! + stepM / v);
  }
  const lastV = Math.max(5, speedKph[speedKph.length - 1]! / 3.6);
  const raw = times[times.length - 1]! + (track.lengthM - (speedKph.length - 1) * stepM) / lastV;
  // Integration error is small; rescale so the replay ends exactly on the real lap time.
  const k = lapTimeS / raw;
  const scaled = times.map((t) => t * k);
  const distances = speedKph.map((_, i) => i * stepM);
  const timeAt = (s: number) => {
    const i = Math.min(distances.length - 1, Math.floor(s / stepM));
    return scaled[i]!;
  };
  return {
    lapTime: lapTimeS,
    times: scaled,
    distances,
    speedKph,
    sectorTimes: [timeAt(track.sectors[0]), timeAt(track.sectors[1]) - timeAt(track.sectors[0]), lapTimeS - timeAt(track.sectors[1])],
  };
}

/** Distance along the lap at elapsed time t (linear interpolation). */
export function distanceAt(replay: LapReplay, t: number, lengthM: number): number {
  const { times, distances } = replay;
  if (t >= times[times.length - 1]!) {
    const t0 = times[times.length - 1]!;
    const s0 = distances[distances.length - 1]!;
    return s0 + ((t - t0) / (replay.lapTime - t0)) * (lengthM - s0);
  }
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) lo = mid;
    else hi = mid;
  }
  const f = (t - times[lo]!) / (times[hi]! - times[lo]! || 1);
  return distances[lo]! + f * (distances[hi]! - distances[lo]!);
}

export function formatLapTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
