import type { TrackData } from '@undercut/data';

/** Venue character: each circuit's surroundings follow the real place (parkland, desert...). */
export interface VenueStyle {
  name: 'parkland' | 'desert';
  night: boolean;
  sky: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  ground: string;
  verge: string;
  gravel: string;
  tarmacRunoff: string;
  runoffStripe: string;
  asphalt: string;
  asphaltRubber: string;
  line: string;
  kerbRed: string;
  kerbWhite: string;
  armco: string;
  tyreWall: string;
  fence: string;
  concrete: string;
  standSeat: string;
  roof: string;
  foliage: string[];
  trunk: string;
  /** Tree count at high quality; low uses a fraction. */
  treeCount: number;
  tree: 'broadleaf' | 'palm';
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  /** Floodlight poles around the lap (night races). */
  floodlights: boolean;
}

const PARKLAND_DAY: VenueStyle = {
  name: 'parkland',
  night: false,
  sky: '#9fb7c9',
  fog: '#b9c6cf',
  fogNear: 300,
  fogFar: 2200,
  ground: '#3f5d2e',
  verge: '#4f7236',
  gravel: '#cbbf9f',
  tarmacRunoff: '#4a4a52',
  runoffStripe: '#2f6bd8',
  asphalt: '#3b3b42',
  asphaltRubber: '#2e2e34',
  line: '#f4f4f6',
  kerbRed: '#e8002d',
  kerbWhite: '#f4f4f6',
  armco: '#b8bcc4',
  tyreWall: '#202024',
  fence: '#8a8f99',
  concrete: '#b5b3ad',
  standSeat: '#2a5fae',
  roof: '#dcdde2',
  foliage: ['#2f5a24', '#3b6b2a', '#4a7a30', '#2a4f22'],
  trunk: '#4a3626',
  treeCount: 4200,
  tree: 'broadleaf',
  hemiSky: '#dfe9f3',
  hemiGround: '#3f5d2e',
  hemiIntensity: 1.4,
  sunColor: '#fff6e5',
  sunIntensity: 1.8,
  floodlights: false,
};

const DESERT_NIGHT: VenueStyle = {
  name: 'desert',
  night: true,
  sky: '#070912',
  fog: '#141220',
  fogNear: 300,
  fogFar: 1500,
  ground: '#6b5a43',
  verge: '#7d6a4f',
  gravel: '#b49a72',
  tarmacRunoff: '#45454e',
  runoffStripe: '#e8002d',
  asphalt: '#45454e',
  asphaltRubber: '#393940',
  line: '#f4f4f6',
  kerbRed: '#e8002d',
  kerbWhite: '#f0f0f4',
  armco: '#c0c4cc',
  tyreWall: '#26262b',
  fence: '#9aa0aa',
  concrete: '#cfc7b6',
  standSeat: '#b8352f',
  roof: '#e8e4da',
  foliage: ['#4d6b2e', '#5a7a34', '#3f5c28'],
  trunk: '#7a6247',
  treeCount: 420,
  tree: 'palm',
  hemiSky: '#c8d0ff',
  hemiGround: '#3b3226',
  hemiIntensity: 1.5,
  sunColor: '#eef2ff',
  sunIntensity: 1.4,
  floodlights: true,
};

const STYLES: Record<string, VenueStyle> = {
  monza: PARKLAND_DAY,
  bahrain: DESERT_NIGHT,
};

export function venueStyle(data: TrackData): VenueStyle {
  return STYLES[data.id] ?? (data.timeOfDay === 'night' ? DESERT_NIGHT : PARKLAND_DAY);
}
