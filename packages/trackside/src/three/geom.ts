import * as THREE from 'three';
import type { Track } from '@undercut/sim';

/** sim (x, y, z-up) -> three (x, y-up, z): X = x, Y = z, Z = -y. */
export type V3 = [number, number, number];

/** World point at centreline index i, lateral offset d (+ = left), height h above the centreline. */
export function trackPoint(t: Track, i: number, d: number, h = 0): V3 {
  return [t.x[i]! - t.ty[i]! * d, t.z[i]! + h, -(t.y[i]! + t.tx[i]! * d)];
}

/** Collects coloured triangles; one builder becomes one draw call. */
export class GeometryBuilder {
  private pos: number[] = [];
  private col: number[] = [];

  tri(a: V3, b: V3, c: V3, color: THREE.Color) {
    this.pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.col.push(color.r, color.g, color.b);
  }

  /** Quad a-b-d-c where a,b are one edge and c,d the opposite edge (a opposite c's side). */
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.Color) {
    this.tri(a, b, c, color);
    this.tri(b, d, c, color);
  }

  /** Axis-aligned-in-local-frame box centred at (x, y, z), rotated by yaw around Y. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number, color: THREE.Color, top?: THREE.Color) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const p = (lx: number, ly: number, lz: number): V3 => [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
    const hx = sx / 2,
      hy = sy / 2,
      hz = sz / 2;
    const v = [p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz), p(-hx, hy, -hz), p(hx, hy, -hz), p(hx, hy, hz), p(-hx, hy, hz)] as const;
    const f = (a: number, b: number, cc: number, d: number, col: THREE.Color) => this.quad(v[a]!, v[b]!, v[d]!, v[cc]!, col);
    f(4, 5, 6, 7, top ?? color);
    f(0, 1, 5, 4, color);
    f(1, 2, 6, 5, color);
    f(2, 3, 7, 6, color);
    f(3, 0, 4, 7, color);
  }

  get empty() {
    return this.pos.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

export interface StripSpec {
  /** Lateral offsets (+ = left) of the two edges at index i. */
  a: (i: number) => number;
  b: (i: number) => number;
  /** Heights of each edge above the centreline. */
  ha?: (i: number) => number;
  hb?: (i: number) => number;
  /** Colour of the quad starting at i, or null to skip it. */
  color: (i: number) => THREE.Color | null;
  /** Restrict to indices [from, to] walking forward over the wrap. */
  from?: number;
  to?: number;
}

/** A flat (or sloped) ribbon following the centreline. */
export function strip(gb: GeometryBuilder, t: Track, spec: StripSpec) {
  const from = spec.from ?? 0;
  const count = spec.to === undefined ? t.n : ((spec.to - from + t.n) % t.n) + 1;
  for (let k = 0; k < count; k++) {
    const i = t.wrap(from + k);
    if (spec.to !== undefined && k === count - 1) break;
    const j = t.wrap(i + 1);
    const c = spec.color(i);
    if (!c) continue;
    const ha = spec.ha ?? (() => 0);
    const hb = spec.hb ?? ha;
    gb.quad(trackPoint(t, i, spec.a(i), ha(i)), trackPoint(t, i, spec.b(i), hb(i)), trackPoint(t, j, spec.a(j), ha(j)), trackPoint(t, j, spec.b(j), hb(j)), c);
  }
}

/** A vertical wall following the centreline at lateral offset d(i), from height h0 to h1. */
export function wall(gb: GeometryBuilder, t: Track, d: (i: number) => number, h0: number, h1: number, color: (i: number) => THREE.Color | null) {
  for (let i = 0; i < t.n; i++) {
    const j = t.wrap(i + 1);
    const c = color(i);
    if (!c) continue;
    gb.quad(trackPoint(t, i, d(i), h0), trackPoint(t, i, d(i), h1), trackPoint(t, j, d(j), h0), trackPoint(t, j, d(j), h1), c);
  }
}

export const col = (hex: string) => new THREE.Color(hex);
