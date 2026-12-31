/**
 * Snapshot a race world into plain data a worker can receive (structured clone), and
 * rebuild it there with its classes intact. Exact: every number is copied as is, so a
 * re-run from a snapshot is bit-for-bit the race from that moment.
 *
 * - Objects of registered classes are tagged and get their prototype back on unpack.
 * - Shared, read-only objects (the track, the pit lane) are passed by name and supplied
 *   again on the other side.
 * - Repeated references (the pit wall points at the race) stay one object.
 */
import { AutoDriver, Race, RivalDriver, Rng, pitLane, type Track } from '@undercut/sim';
import { RivalPitWall } from '@/lib/game/pitwall';
import { RaceWorld } from '@/lib/game/world';

const CLASSES: Record<string, { prototype: object }> = { Race, Rng, RivalDriver, AutoDriver, RivalPitWall, RaceWorld };
const TAG = new Map<object, string>(Object.entries(CLASSES).map(([k, c]) => [c.prototype, k]));

type Packed = unknown;

export interface WorldSnapshot {
  trackId: string;
  tree: Packed;
}

export function packWorld(world: RaceWorld, trackId: string): WorldSnapshot {
  const shared = new Map<object, string>([
    [world.track, 'track'],
    [world.race.pitLane, 'pitLane'],
  ]);
  const ids = new Map<object, number>();
  const walk = (v: unknown): Packed => {
    if (v === null || typeof v !== 'object') return v;
    const name = shared.get(v);
    if (name) return { __ref: name };
    const seen = ids.get(v);
    if (seen !== undefined) return { __see: seen };
    if (ArrayBuffer.isView(v)) return (v as Float64Array).slice(); // typed arrays clone as values
    const id = ids.size;
    ids.set(v, id);
    if (Array.isArray(v)) return { __id: id, __arr: v.map(walk) };
    if (v instanceof Set) return { __id: id, __set: [...v].map(walk) };
    if (v instanceof Map) return { __id: id, __map: [...v].map(([k, x]) => [walk(k), walk(x)]) };
    const proto = Object.getPrototypeOf(v);
    const tag = proto === Object.prototype ? null : TAG.get(proto);
    if (tag === undefined) throw new Error('packWorld: unregistered class in the race world');
    const fields: Record<string, Packed> = {};
    for (const k of Object.keys(v)) fields[k] = walk((v as Record<string, unknown>)[k]);
    return { __id: id, __cls: tag, __obj: fields };
  };
  return { trackId, tree: walk(world) };
}

export function unpackWorld(snap: WorldSnapshot, track: Track): RaceWorld {
  const shared: Record<string, object> = { track, pitLane: pitLane(track) };
  const byId = new Map<number, unknown>();
  const walk = (v: Packed): unknown => {
    if (v === null || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
    const o = v as Record<string, unknown>;
    if ('__ref' in o) return shared[o.__ref as string];
    if ('__see' in o) return byId.get(o.__see as number);
    const id = o.__id as number;
    if ('__arr' in o) {
      const out: unknown[] = [];
      byId.set(id, out);
      for (const x of o.__arr as Packed[]) out.push(walk(x));
      return out;
    }
    if ('__set' in o) {
      const out = new Set<unknown>();
      byId.set(id, out);
      for (const x of o.__set as Packed[]) out.add(walk(x));
      return out;
    }
    if ('__map' in o) {
      const out = new Map<unknown, unknown>();
      byId.set(id, out);
      for (const [k, x] of o.__map as [Packed, Packed][]) out.set(walk(k), walk(x));
      return out;
    }
    const cls = o.__cls as string | null;
    const out = Object.create(cls ? CLASSES[cls]!.prototype : Object.prototype) as Record<string, unknown>;
    byId.set(id, out);
    for (const [k, x] of Object.entries(o.__obj as Record<string, Packed>)) out[k] = walk(x);
    return out;
  };
  return walk(snap.tree) as RaceWorld;
}
