import * as THREE from 'three';
import type { Track } from '@undercut/sim';

/*
 * Grey-box venue geometry generated from the track centreline. World mapping:
 * sim (x, y, z-elevation) -> three (x, z, -y). Week 2 replaces this with packages/trackside.
 */

export const toWorld = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

interface Strip {
  /** Lateral offsets (m, + = left) of the strip's inner and outer edges. */
  from: number;
  to: number;
  lift: number;
  /** Return a colour for point i, or null to skip the quad starting at i. */
  color: (i: number) => THREE.Color | null;
}

function buildStrip(track: Track, strip: Strip): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const n = track.n;
  const edge = (i: number, d: number) => {
    const nx = -track.ty[i]!;
    const ny = track.tx[i]!;
    return [track.x[i]! + nx * d, track.z[i]! + strip.lift, -(track.y[i]! + ny * d)] as const;
  };
  for (let i = 0; i < n; i++) {
    const c = strip.color(i);
    if (!c) continue;
    const j = (i + 1) % n;
    const a = edge(i, strip.from);
    const b = edge(i, strip.to);
    const cc = edge(j, strip.from);
    const d = edge(j, strip.to);
    pos.push(...a, ...b, ...cc, ...b, ...d, ...cc);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export interface VenuePalette {
  asphalt: string;
  asphaltRubber: string;
  line: string;
  kerbRed: string;
  kerbWhite: string;
  verge: string;
}

export function buildVenue(track: Track, palette: VenuePalette) {
  const hw = track.halfWidth;
  const asphalt = new THREE.Color(palette.asphalt);
  const rubber = new THREE.Color(palette.asphaltRubber);
  const line = new THREE.Color(palette.line);
  const red = new THREE.Color(palette.kerbRed);
  const white = new THREE.Color(palette.kerbWhite);
  const verge = new THREE.Color(palette.verge);

  // Kerbs where the corner is tight enough, on both sides; ~4 m stripes.
  const kerbAt = (i: number) => {
    for (let k = -8; k <= 8; k += 2) if (Math.abs(track.curvature[track.wrap(i + k)]!) > 1 / 180) return true;
    return false;
  };
  const kerbColor = (i: number) => (kerbAt(i) ? (Math.floor(i / 2) % 2 === 0 ? red : white) : null);

  const surface = buildStrip(track, {
    from: hw,
    to: -hw,
    lift: 0,
    // Darker rubbered-in band where cars brake and turn.
    color: (i) => (Math.abs(track.curvature[i]!) > 1 / 300 ? rubber : asphalt),
  });
  const lines = [
    buildStrip(track, { from: hw - 0.15, to: hw - 0.45, lift: 0.02, color: () => line }),
    buildStrip(track, { from: -hw + 0.45, to: -hw + 0.15, lift: 0.02, color: () => line }),
  ];
  const kerbs = [
    buildStrip(track, { from: hw + 1.3, to: hw, lift: 0.04, color: kerbColor }),
    buildStrip(track, { from: -hw, to: -hw - 1.3, lift: 0.04, color: kerbColor }),
  ];
  const verges = [
    buildStrip(track, { from: hw + 30, to: hw, lift: -0.03, color: () => verge }),
    buildStrip(track, { from: -hw, to: -hw - 30, lift: -0.03, color: () => verge }),
  ];

  // Start/finish line across the track at s = 0.
  const start = buildStrip(track, {
    from: hw,
    to: -hw,
    lift: 0.025,
    color: (i) => (i === 0 ? line : null),
  });

  return { surface, lines, kerbs, verges, start };
}
