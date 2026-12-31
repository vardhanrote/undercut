import type { CornerDelta, CornerKind } from './corners';

/**
 * Long-term memory of how this visitor drives, kept in their own browser (localStorage) across
 * visits: running averages per kind of corner and per corner of each track.
 */
export interface Stat {
  n: number;
  brakeEarlyM: number;
  minSpeedDeltaKph: number;
  lossS: number;
}

export interface DriverProfile {
  v: 1;
  laps: number;
  kinds: Partial<Record<CornerKind, Stat>>;
  /** Keyed "trackId:corner". */
  corners: Record<string, Stat>;
}

export const emptyProfile = (): DriverProfile => ({ v: 1, laps: 0, kinds: {}, corners: {} });

/** Recent laps count most: the average forgets laps older than about this many samples. */
const WINDOW = 20;

function blend(s: Stat | undefined, d: CornerDelta): Stat {
  const prev = s ?? { n: 0, brakeEarlyM: 0, minSpeedDeltaKph: 0, lossS: 0 };
  const n = prev.n + 1;
  const k = 1 / Math.min(n, WINDOW);
  const mix = (a: number, b: number) => a + (b - a) * k;
  return {
    n,
    // A corner taken without braking says nothing about brake points: keep the old average.
    brakeEarlyM: d.brakeEarlyM === null ? prev.brakeEarlyM : mix(prev.brakeEarlyM, d.brakeEarlyM),
    minSpeedDeltaKph: mix(prev.minSpeedDeltaKph, d.minSpeedDeltaKph),
    lossS: mix(prev.lossS, d.lossS),
  };
}

/** Fold one clean lap's corner deltas into the profile (returns a new profile). */
export function updateProfile(p: DriverProfile, trackId: string, deltas: readonly CornerDelta[]): DriverProfile {
  const kinds = { ...p.kinds };
  const corners = { ...p.corners };
  for (const d of deltas) {
    kinds[d.kind] = blend(kinds[d.kind], d);
    corners[`${trackId}:${d.corner}`] = blend(corners[`${trackId}:${d.corner}`], d);
  }
  return { v: 1, laps: p.laps + 1, kinds, corners };
}

const KIND_NAME: Record<CornerKind, string> = { slow: 'slow corners', medium: 'medium-speed corners', fast: 'fast corners' };
/** Laps of evidence before the profile says anything. */
export const PROFILE_MIN_LAPS = 3;

/** What the crew should know about this driver: at most three short facts. */
export function tendencies(p: DriverProfile, trackId: string): string[] {
  if (p.laps < PROFILE_MIN_LAPS) return [];
  const out: { score: number; text: string }[] = [];
  for (const [kind, s] of Object.entries(p.kinds) as [CornerKind, Stat][]) {
    if (s.n < PROFILE_MIN_LAPS) continue;
    if (s.brakeEarlyM >= 10) out.push({ score: s.brakeEarlyM / 10, text: `Brakes early in ${KIND_NAME[kind]} (about ${Math.round(s.brakeEarlyM)} m)` });
    else if (s.brakeEarlyM <= -10) out.push({ score: -s.brakeEarlyM / 10, text: `Brakes late and runs deep in ${KIND_NAME[kind]}` });
    if (s.minSpeedDeltaKph <= -8) out.push({ score: -s.minSpeedDeltaKph / 8, text: `Too slow at the apex of ${KIND_NAME[kind]} (${Math.round(s.minSpeedDeltaKph)} km/h)` });
  }
  const here = Object.entries(p.corners)
    .filter(([k, s]) => k.startsWith(`${trackId}:`) && s.n >= PROFILE_MIN_LAPS)
    .sort((a, b) => b[1].lossS - a[1].lossS)[0];
  if (here && here[1].lossS >= 0.2) out.push({ score: 10, text: `Weakest corner here: ${here[0].slice(trackId.length + 1)} (${here[1].lossS.toFixed(1)} s a lap)` });
  return out
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.text);
}

const KEY = 'undercut.driver.v1';

export function loadProfile(): DriverProfile {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const p = raw ? (JSON.parse(raw) as DriverProfile) : null;
    return p && p.v === 1 ? p : emptyProfile();
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: DriverProfile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode or storage full: the profile just isn't remembered.
  }
}

export function clearProfile() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
