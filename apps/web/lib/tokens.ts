/**
 * Design tokens for code that can't use CSS (three.js materials, canvas). Reads the live CSS
 * variables from styles/tokens.css, so colours keep a single source of truth.
 */
export type ColourToken =
  | 'carbon'
  | 'asphalt'
  | 'graphite'
  | 'smoke'
  | 'signal'
  | 'paper'
  | 'tarmac'
  | 'red'
  | 'red-glow'
  | 'purple'
  | 'green'
  | 'yellow'
  | 'deploy'
  | 'harvest';

export function token(name: ColourToken): string {
  if (typeof document === 'undefined') return '#000000';
  return getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim() || '#000000';
}
