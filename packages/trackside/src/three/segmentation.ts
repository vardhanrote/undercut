import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import { KERB_WIDTH, RUNOFF, type Layout } from '../layout';
import { GeometryBuilder, strip } from './geom';

/**
 * Ground truth for the `track-seg` vision model: the same ground strips as `buildSurfaces`,
 * but each coloured by its class instead of its look. Rendered unlit, the red channel of every
 * pixel is `class * SEG_STEP / 255`, so the exporter can read classes straight off the frame.
 */
export const SEG_CLASSES = ['other', 'track', 'kerb', 'runoff', 'grass'] as const;
export type SegClass = (typeof SEG_CLASSES)[number];
export const SEG = { other: 0, track: 1, kerb: 2, runoff: 3, grass: 4 } as const;
/** Red-channel step between classes (8-bit), wide enough to survive any rounding. */
export const SEG_STEP = 40;

/** A colour whose raw red value encodes the class (no colour-space conversion). */
export function segColour(k: number): THREE.Color {
  return new THREE.Color().setRGB((k * SEG_STEP) / 255, 0, 0, THREE.LinearSRGBColorSpace);
}

export function buildSegmentationGround(t: Track, L: Layout): THREE.BufferGeometry {
  const hw = t.halfWidth;
  const c = {
    track: segColour(SEG.track),
    kerb: segColour(SEG.kerb),
    runoff: segColour(SEG.runoff),
    grass: segColour(SEG.grass),
  };
  const gb = new GeometryBuilder();
  for (const [side, sg] of [
    [L.left, 1],
    [L.right, -1],
  ] as const) {
    // Gravel and tarmac run-off count as run-off; grass run-off is grass.
    strip(gb, t, { a: () => sg * hw, b: (i) => sg * (hw + side.runoff[i]!), ha: () => -0.03, color: (i) => (side.kind[i] === RUNOFF.grass ? c.grass : c.runoff) });
    strip(gb, t, { a: (i) => sg * (hw + side.runoff[i]!), b: (i) => sg * side.barrier[i]!, ha: () => -0.03, color: () => c.grass });
    strip(gb, t, {
      a: (i) => sg * side.barrier[i]!,
      b: (i) => sg * Math.min(side.barrier[i]! + 22, Math.max(side.barrier[i]!, side.clearance[i]! - 0.5)),
      ha: () => -0.03,
      hb: () => -0.4,
      color: () => c.grass,
    });
  }
  strip(gb, t, { a: () => hw, b: () => -hw, color: () => c.track });
  for (const k of L.kerbs) {
    const sg = k.side === 'left' ? 1 : -1;
    strip(gb, t, { a: () => sg * hw, b: () => sg * (hw + KERB_WIDTH), ha: () => 0.01, hb: () => 0.07, from: k.from, to: k.to, color: () => c.kerb });
  }
  return gb.build();
}
