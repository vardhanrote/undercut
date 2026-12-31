/**
 * The garage setup the player races with, per circuit, in their own browser (localStorage).
 * Browser-safe; no server copy.
 */
import { BASE_SETUP, clampSetup, setupDiff, type Setup } from '@undercut/sim';

const key = (trackId: string) => `undercut.setup.${trackId}`;

export function loadRaceSetup(trackId: string): Setup | null {
  try {
    const raw = localStorage.getItem(key(trackId));
    if (!raw) return null;
    const s = clampSetup({ ...BASE_SETUP, ...(JSON.parse(raw) as Partial<Setup>) });
    return setupDiff(BASE_SETUP, s).length ? s : null;
  } catch {
    return null;
  }
}

export function saveRaceSetup(trackId: string, s: Setup | null) {
  try {
    if (s && setupDiff(BASE_SETUP, s).length) localStorage.setItem(key(trackId), JSON.stringify(s));
    else localStorage.removeItem(key(trackId));
  } catch {
    /* storage blocked */
  }
}
