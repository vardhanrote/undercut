/**
 * Fictional trackside advertisers, invented for UNDERCUT. Not real companies; any
 * resemblance is unintended. Colours stay inside the project palette's spirit.
 */
export interface Brand {
  name: string;
  tagline: string;
  bg: string;
  fg: string;
  accent: string;
}

export const BRANDS: Brand[] = [
  { name: 'QUELLAR', tagline: 'Precision fluids', bg: '#15151e', fg: '#f4f4f6', accent: '#e8002d' },
  { name: 'VANTOR FUEL', tagline: 'Burns cleaner', bg: '#f2c200', fg: '#15151e', accent: '#15151e' },
  { name: 'NORDHALE', tagline: 'Timing systems', bg: '#1f3d8a', fg: '#f4f4f6', accent: '#00a6c8' },
  { name: 'HALVARD', tagline: 'Tyres for the long run', bg: '#f4f4f6', fg: '#15151e', accent: '#e8002d' },
  { name: 'CIRREX', tagline: 'Cloud logistics', bg: '#00a6c8', fg: '#0a0a0f', accent: '#f4f4f6' },
  { name: 'TALVIK', tagline: 'Watches', bg: '#2a2a35', fg: '#e9d9a6', accent: '#e9d9a6' },
  { name: 'AURELUX', tagline: 'Energy drinks', bg: '#e8002d', fg: '#f4f4f6', accent: '#15151e' },
];
