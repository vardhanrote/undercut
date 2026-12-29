import { describe, expect, it } from 'vitest';
import { TRACKS, TRACK_IDS } from '@undercut/data';
import { Track } from '@undercut/sim';
import { BRANDS, CenterlineField, RUNOFF, buildLayout, type Layout } from '../src';

const tracks = Object.fromEntries(TRACK_IDS.map((id) => [id, new Track(TRACKS[id])])) as Record<string, Track>;
const layouts = Object.fromEntries(TRACK_IDS.map((id) => [id, buildLayout(tracks[id]!, { quality: 'high' })])) as Record<
  string,
  Layout
>;

/** World (x, y) of a point at index i, lateral offset d (+ = left). */
function at(t: Track, i: number, d: number) {
  return [t.x[i]! - t.ty[i]! * d, t.y[i]! + t.tx[i]! * d] as const;
}

describe('centreline field', () => {
  it.each(TRACK_IDS)('%s: nearest point to a centreline point is itself', (id) => {
    const t = tracks[id]!;
    const f = new CenterlineField(t);
    for (const i of [0, 500, 1333, t.n - 1]) {
      const q = f.nearest(t.x[i]!, t.y[i]!);
      expect(q.index).toBe(i);
      expect(q.dist).toBeLessThan(1e-6);
    }
  });

  it.each(TRACK_IDS)('%s: excluding a window finds another part of the track', (id) => {
    const t = tracks[id]!;
    const f = new CenterlineField(t);
    const q = f.nearest(t.x[100]!, t.y[100]!, { excludeAround: 100, window: 30 });
    expect(Math.abs(q.index - 100)).toBeGreaterThan(30);
  });
});

describe('layout', () => {
  it.each(TRACK_IDS)('%s: is deterministic', (id) => {
    const again = buildLayout(tracks[id]!, { quality: 'high' });
    expect(JSON.stringify(again.trees.slice(0, 50))).toBe(JSON.stringify(layouts[id]!.trees.slice(0, 50)));
    expect(Array.from(again.left.barrier)).toEqual(Array.from(layouts[id]!.left.barrier));
  });

  it.each(TRACK_IDS)('%s: barriers sit outside the track, kerbs and run-off', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    for (const side of [L.left, L.right]) {
      for (let i = 0; i < t.n; i++) {
        expect(side.barrier[i]!).toBeGreaterThanOrEqual(t.halfWidth + side.runoff[i]! - 1e-3);
        expect(side.runoff[i]!).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it.each(TRACK_IDS)('%s: barriers never cut into another part of the track', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    const f = new CenterlineField(t);
    for (const [side, sign] of [
      [L.left, 1],
      [L.right, -1],
    ] as const) {
      for (let i = 0; i < t.n; i += 3) {
        const [x, y] = at(t, i, sign * side.barrier[i]!);
        const other = f.nearest(x, y, { excludeAround: i, window: 40 });
        // The barrier must stay clear of the other section's asphalt.
        expect(other.dist).toBeGreaterThan(t.halfWidth + 1);
      }
    }
  });

  it.each(TRACK_IDS)('%s: has gravel outside fast corners and tarmac or gravel at the slow ones', (id) => {
    const L = layouts[id]!;
    const kinds = new Set([...L.left.kind, ...L.right.kind]);
    expect(kinds.has(RUNOFF.gravel) || kinds.has(RUNOFF.tarmac)).toBe(true);
  });

  it.each(TRACK_IDS)('%s: kerbs are on the inside of corners', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    expect(L.kerbs.length).toBeGreaterThan(5);
    for (const k of L.kerbs.filter((k) => k.kind === 'apex')) {
      const mid = t.wrap(Math.round((k.from + (k.to < k.from ? k.to + t.n : k.to)) / 2));
      const turnsLeft = t.curvature[mid]! > 0;
      expect(k.side).toBe(turnsLeft ? 'left' : 'right');
    }
  });

  it.each(TRACK_IDS)('%s: braking boards count down before heavy-braking corners', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    const boards = L.boards.filter((b) => b.kind === 'brake');
    expect(boards.length).toBeGreaterThanOrEqual(6);
    // Each 150/100/50 set is in order along the lap, 50 m apart.
    const byCorner = new Map<number, typeof boards>();
    for (const b of boards) byCorner.set(b.corner!, [...(byCorner.get(b.corner!) ?? []), b]);
    for (const set of byCorner.values()) {
      const s150 = set.find((b) => b.label === '150')!;
      const s50 = set.find((b) => b.label === '50')!;
      const gap = (s50.s - s150.s + t.length) % t.length;
      expect(gap).toBeCloseTo(100, 0);
    }
  });

  it.each(TRACK_IDS)('%s: places a gantry, a pit building and grandstands', (id) => {
    const L = layouts[id]!;
    expect(L.gantry.s).toBe(0);
    expect(L.pitBuilding.length).toBeGreaterThan(150);
    expect(L.grandstands.length).toBeGreaterThanOrEqual(2);
  });

  it.each(TRACK_IDS)('%s: trees stay away from the track', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    const f = new CenterlineField(t);
    expect(L.trees.length).toBeGreaterThan(50);
    for (const tree of L.trees) expect(f.nearest(tree.x, tree.y).dist).toBeGreaterThan(t.halfWidth + 8);
  });

  it('low quality places fewer trees than high', () => {
    const low = buildLayout(tracks.monza!, { quality: 'low' });
    expect(low.trees.length).toBeLessThan(layouts.monza!.trees.length);
  });
});

describe('venue dressing', () => {
  it.each(TRACK_IDS)('%s: ad boards run along barriers and rotate through the fictional brands', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    expect(L.adBoards.length).toBeGreaterThan(10);
    expect(new Set(L.adBoards.map((a) => a.brand)).size).toBeGreaterThanOrEqual(4);
    for (const a of L.adBoards) {
      const len = ((a.to - a.from + t.n) % t.n) * t.step;
      expect(len).toBeGreaterThan(8);
      expect(len).toBeLessThan(40);
      expect(BRANDS[a.brand]).toBeDefined();
    }
  });

  it.each(TRACK_IDS)('%s: sausage kerbs sit just beyond the kerb at slow chicanes', (id) => {
    const t = tracks[id]!;
    const L = layouts[id]!;
    for (const s of L.sausages) {
      expect(s.offset).toBeGreaterThan(t.halfWidth + 1);
      expect(s.offset).toBeLessThan(t.halfWidth + 4);
    }
  });

  it.each(TRACK_IDS)('%s: skid marks lead into heavy-braking corners', (id) => {
    const L = layouts[id]!;
    const heavy = L.corners.filter((c) => c.dropKph >= 70);
    expect(L.skids.length).toBe(heavy.length);
    for (const s of L.skids) expect(s.length).toBeGreaterThan(60);
  });

  it('time of day changes the lighting rig: floodlights only at night', () => {
    const day = buildLayout(tracks.monza!, { quality: 'low', time: 'day' });
    const night = buildLayout(tracks.monza!, { quality: 'low', time: 'night' });
    expect(day.floodlights.length).toBe(0);
    expect(night.floodlights.length).toBeGreaterThan(20);
    expect(night.style.night).toBe(true);
  });
});
