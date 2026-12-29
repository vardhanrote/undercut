import type { TrackData } from '@undercut/data';

/** Largest plan-view span of the model, in scene units. */
export const SPAN = 10;
/** Height the highest point of the lap is drawn at, whatever the real elevation change. */
export const PEAK = 1.3;

export interface StageModel {
  /** Centreline in scene units (x right, y up, z towards the viewer), closed. */
  points: [number, number, number][];
  /** How many times the real elevation is stretched vertically. */
  exaggeration: number;
}

/**
 * The centreline in scene units: plan view rotated like the broadcast map, elevation stretched
 * so the highest point sits at PEAK. Plain maths, no three.js, so pages can use it cheaply.
 */
export function stageModel(track: TrackData): StageModel {
  const a = (track.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const every = Math.max(1, Math.round(track.points.length / 600));
  const raw: [number, number, number][] = [];
  for (let i = 0; i < track.points.length; i += every) {
    const [x, y, z] = track.points[i]!;
    raw.push([x * cos + y * sin, -x * sin + y * cos, z]);
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, y, z] of raw) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const scale = SPAN / Math.max(maxX - minX, maxY - minY);
  const lift = PEAK / Math.max(0.5, maxZ - minZ);
  const points = raw.map(([x, y, z]) => [(x - cx) * scale, (z - minZ) * lift, -(y - cy) * scale] as [number, number, number]);
  return { points, exaggeration: lift / scale };
}
