import { getGPUTier } from 'detect-gpu';
import type { Quality } from '@undercut/trackside';

export type QualitySetting = 'auto' | Quality;
export const QUALITY_SETTINGS: QualitySetting[] = ['auto', 'low', 'medium', 'high'];

const STORAGE_KEY = 'undercut.quality';
const DETECTED_KEY = 'undercut.quality.detected';

const isQuality = (v: unknown): v is Quality => v === 'low' || v === 'medium' || v === 'high';

/** ?quality= in the URL wins, then the visitor's saved choice, then auto. */
export function loadSetting(): QualitySetting {
  const fromUrl = new URLSearchParams(window.location.search).get('quality');
  if (isQuality(fromUrl)) return fromUrl;
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return isQuality(saved) ? saved : 'auto';
}

export function saveSetting(setting: QualitySetting) {
  if (setting === 'auto') window.localStorage.removeItem(STORAGE_KEY);
  else window.localStorage.setItem(STORAGE_KEY, setting);
}

/**
 * Pick a preset from the GPU's benchmark tier. Benchmark data is served from our own
 * origin (copied from the detect-gpu package at build time), never from a CDN.
 */
export async function detectQuality(): Promise<Quality> {
  const cached = window.sessionStorage.getItem(DETECTED_KEY);
  if (isQuality(cached)) return cached;
  let quality: Quality = 'low';
  try {
    const gpu = await getGPUTier({ benchmarksURL: '/gpu-benchmarks' });
    quality = gpu.isMobile || gpu.tier <= 1 ? 'low' : gpu.tier === 2 ? 'medium' : 'high';
  } catch {
    quality = 'low'; // unknown GPU: the safe choice
  }
  window.sessionStorage.setItem(DETECTED_KEY, quality);
  return quality;
}
