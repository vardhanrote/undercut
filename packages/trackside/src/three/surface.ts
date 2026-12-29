import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import { KERB_WIDTH, RUNOFF, type Layout } from '../layout';
import { GeometryBuilder, col, strip } from './geom';

/**
 * Ground-level surfaces in three draw calls (run-off/verges, asphalt, paint/kerbs), each with
 * its own polygon offset so the layers never flicker in the distance.
 */
export function buildSurfaces(t: Track, L: Layout) {
  const S = L.style;
  const hw = t.halfWidth;
  const C = {
    asphalt: col(S.asphalt),
    rubber: col(S.asphaltRubber),
    line: col(S.line),
    red: col(S.kerbRed),
    white: col(S.kerbWhite),
    verge: col(S.verge),
    vergeDark: col(S.verge).multiplyScalar(0.86),
    gravel: col(S.gravel),
    tarmac: col(S.tarmacRunoff),
    stripe: col(S.runoffStripe),
  };

  // --- Run-off and verges ---
  const base = new GeometryBuilder();
  for (const [side, sg] of [
    [L.left, 1],
    [L.right, -1],
  ] as const) {
    const kindColor = (i: number) => {
      const k = side.kind[i];
      if (k === RUNOFF.gravel) return C.gravel;
      if (k === RUNOFF.tarmac) {
        // Painted bands across tarmac run-off, about 6 m each.
        return Math.floor(i / 3) % 4 === 0 ? C.stripe : C.tarmac;
      }
      return Math.floor(i / 6) % 2 ? C.verge : C.vergeDark; // mown stripes
    };
    strip(base, t, { a: () => sg * hw, b: (i) => sg * (hw + side.runoff[i]!), ha: () => -0.03, color: kindColor });
    // Grass between run-off and barrier, then out past it, sloping down to meet the terrain.
    strip(base, t, {
      a: (i) => sg * (hw + side.runoff[i]!),
      b: (i) => sg * side.barrier[i]!,
      ha: () => -0.03,
      color: (i) => (Math.floor(i / 6) % 2 ? C.verge : C.vergeDark),
    });
    strip(base, t, {
      a: (i) => sg * side.barrier[i]!,
      b: (i) => sg * Math.min(side.barrier[i]! + 22, Math.max(side.barrier[i]!, side.clearance[i]! - 0.5)),
      ha: () => -0.03,
      hb: () => -0.4,
      color: () => C.verge,
    });
  }

  // --- Asphalt, with a darker rubbered-in band through the corners ---
  const asphalt = new GeometryBuilder();
  strip(asphalt, t, { a: () => hw, b: () => -hw, color: (i) => (Math.abs(t.curvature[i]!) > 1 / 300 ? C.rubber : C.asphalt) });

  // --- Paint and kerbs ---
  const paint = new GeometryBuilder();
  strip(paint, t, { a: () => hw - 0.15, b: () => hw - 0.45, color: () => C.line });
  strip(paint, t, { a: () => -hw + 0.45, b: () => -hw + 0.15, color: () => C.line });
  strip(paint, t, { a: () => hw, b: () => -hw, from: 0, to: 1, color: () => C.line }); // start/finish line
  for (const k of L.kerbs) {
    const sg = k.side === 'left' ? 1 : -1;
    const stripe = (i: number) => (Math.floor(i / 2) % 2 === 0 ? C.red : C.white);
    // Flat kerb at the track edge, raised slightly towards its outer edge.
    strip(paint, t, { a: () => sg * hw, b: () => sg * (hw + KERB_WIDTH), ha: () => 0.01, hb: () => 0.07, from: k.from, to: k.to, color: stripe });
  }

  return { base: base.build(), asphalt: asphalt.build(), paint: paint.build() };
}

export function surfaceMaterials() {
  const m = (offset: number) =>
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: offset !== 0, polygonOffsetFactor: offset, polygonOffsetUnits: offset });
  return { base: m(2), asphalt: m(0), paint: m(-2) };
}
