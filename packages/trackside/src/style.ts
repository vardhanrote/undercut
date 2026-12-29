import type { TrackData } from '@undercut/data';

export type TimeOfDay = 'day' | 'golden' | 'night';
export const TIMES_OF_DAY: TimeOfDay[] = ['day', 'golden', 'night'];

/** Venue character (parkland, desert...) combined with the time of day. */
export interface VenueStyle {
  name: 'parkland' | 'desert';
  time: TimeOfDay;
  night: boolean;
  skyTop: string;
  skyHorizon: string;
  /** Sun direction: elevation above the horizon and azimuth (degrees). */
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  sunDisc: string;
  stars: boolean;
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
  skid: string;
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
  /** Floodlight masts around the lap. */
  floodlights: boolean;
}

type Base = Omit<
  VenueStyle,
  | 'time'
  | 'night'
  | 'skyTop'
  | 'skyHorizon'
  | 'sunElevationDeg'
  | 'sunAzimuthDeg'
  | 'sunDisc'
  | 'stars'
  | 'fog'
  | 'fogNear'
  | 'fogFar'
  | 'hemiSky'
  | 'hemiIntensity'
  | 'sunColor'
  | 'sunIntensity'
  | 'floodlights'
>;

const PARKLAND: Base = {
  name: 'parkland',
  ground: '#3f5d2e',
  verge: '#4f7236',
  gravel: '#cbbf9f',
  tarmacRunoff: '#4a4a52',
  runoffStripe: '#2f6bd8',
  asphalt: '#3b3b42',
  asphaltRubber: '#2e2e34',
  skid: '#232328',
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
  hemiGround: '#3f5d2e',
};

const DESERT: Base = {
  name: 'desert',
  ground: '#8a7254',
  verge: '#9a805e',
  gravel: '#c4a77c',
  tarmacRunoff: '#45454e',
  runoffStripe: '#e8002d',
  asphalt: '#424249',
  asphaltRubber: '#36363c',
  skid: '#26262b',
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
  hemiGround: '#5a4a36',
};

const TIME: Record<TimeOfDay, Omit<VenueStyle, keyof Base | 'time'>> = {
  day: {
    night: false,
    skyTop: '#4f86c6',
    skyHorizon: '#c3d6e3',
    sunElevationDeg: 52,
    sunAzimuthDeg: 35,
    sunDisc: '#fffbe8',
    stars: false,
    fog: '#c3d6e3',
    fogNear: 300,
    fogFar: 2200,
    hemiSky: '#dfe9f3',
    hemiIntensity: 1.4,
    sunColor: '#fff6e5',
    sunIntensity: 1.8,
    floodlights: false,
  },
  golden: {
    night: false,
    skyTop: '#33528a',
    skyHorizon: '#f3a45c',
    sunElevationDeg: 7,
    sunAzimuthDeg: 250,
    sunDisc: '#ffd59a',
    stars: false,
    fog: '#e9b48a',
    fogNear: 250,
    fogFar: 1900,
    hemiSky: '#ffd8b4',
    hemiIntensity: 1.35,
    sunColor: '#ffb066',
    sunIntensity: 2.2,
    floodlights: false,
  },
  night: {
    night: true,
    skyTop: '#020309',
    skyHorizon: '#161b33',
    sunElevationDeg: 60,
    sunAzimuthDeg: 120,
    sunDisc: '#000000',
    stars: true,
    fog: '#121628',
    fogNear: 300,
    fogFar: 1500,
    // Floodlit: the circuit is lit nearly as brightly as day, with a cool cast.
    hemiSky: '#c8d0ff',
    hemiIntensity: 1.55,
    sunColor: '#eef2ff',
    sunIntensity: 1.3,
    floodlights: true,
  },
};

const BASES: Record<string, Base> = { monza: PARKLAND, bahrain: DESERT };

export function defaultTimeOfDay(data: TrackData): TimeOfDay {
  return data.timeOfDay === 'night' ? 'night' : 'day';
}

export function venueStyle(data: TrackData, time: TimeOfDay = defaultTimeOfDay(data)): VenueStyle {
  const base = BASES[data.id] ?? (data.timeOfDay === 'night' ? DESERT : PARKLAND);
  return { ...base, ...TIME[time], time };
}
