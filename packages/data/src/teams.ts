/**
 * The fictional grid. Team names, drivers and liveries are invented for UNDERCUT:
 * no real teams, drivers or sponsors. Colours are livery colours, not UI tokens.
 */

export interface Livery {
  /** Main body colour. */
  primary: string;
  /** Second colour: engine cover, wing endplates. */
  secondary: string;
  /** Thin accent stripes, number. */
  accent: string;
}

export interface Team {
  id: string;
  name: string;
  short: string;
  driver: { first: string; last: string; code: string; number: number };
  livery: Livery;
  /** Pace relative to the field, 0..1: scales the AI's grip use. The player team ignores it. */
  pace: number;
}

export const PLAYER_TEAM_ID = 'undercut';

export const TEAMS: readonly Team[] = [
  {
    id: 'undercut',
    name: 'Undercut Racing',
    short: 'UND',
    driver: { first: 'You', last: 'Player', code: 'YOU', number: 1 },
    livery: { primary: '#E8002D', secondary: '#15151E', accent: '#FFFFFF' },
    pace: 1,
  },
  {
    id: 'halcyon',
    name: 'Halcyon Motorsport',
    short: 'HAL',
    driver: { first: 'Mateo', last: 'Ferrand', code: 'FER', number: 7 },
    livery: { primary: '#00A3A1', secondary: '#F4F6F8', accent: '#0A2D3D' },
    pace: 0.95,
  },
  {
    id: 'kestrel',
    name: 'Kestrel Dynamics',
    short: 'KES',
    driver: { first: 'Ilse', last: 'Varga', code: 'VAR', number: 12 },
    livery: { primary: '#1B2A6B', secondary: '#3FD0FF', accent: '#FFFFFF' },
    pace: 0.85,
  },
  {
    id: 'solenne',
    name: 'Solenne Racing',
    short: 'SOL',
    driver: { first: 'Noah', last: 'Achterberg', code: 'ACH', number: 22 },
    livery: { primary: '#F2F0EB', secondary: '#D4A537', accent: '#1C1C1C' },
    pace: 0.75,
  },
  {
    id: 'ironvale',
    name: 'Ironvale',
    short: 'IRV',
    driver: { first: 'Kenji', last: 'Morrow', code: 'MOR', number: 31 },
    livery: { primary: '#4A5058', secondary: '#FFD12E', accent: '#111111' },
    pace: 0.65,
  },
  {
    id: 'arcadia',
    name: 'Arcadia Speed',
    short: 'ARC',
    driver: { first: 'Sofia', last: 'Lindqvist', code: 'LIN', number: 44 },
    livery: { primary: '#5B2BC4', secondary: '#C9CED6', accent: '#FFFFFF' },
    pace: 0.55,
  },
  {
    id: 'nordwind',
    name: 'Nordwind',
    short: 'NWD',
    driver: { first: 'Elias', last: 'Brandt', code: 'BRA', number: 58 },
    livery: { primary: '#4FB3FF', secondary: '#FFFFFF', accent: '#0B3A66' },
    pace: 0.45,
  },
  {
    id: 'corvo',
    name: 'Corvo Engineering',
    short: 'COR',
    driver: { first: 'Amara', last: 'Okafor', code: 'OKA', number: 63 },
    livery: { primary: '#FF5A5F', secondary: '#2B2B33', accent: '#FFFFFF' },
    pace: 0.35,
  },
];

/** The player's seat: always car 0, whatever team they pick. */
export const PLAYER_DRIVER: Team['driver'] = { first: 'You', last: 'Player', code: 'YOU', number: 1 };

/** Drives the house car when the player picks another team. */
export const HOUSE_RESERVE: Team['driver'] = { first: 'Rhys', last: 'Calder', code: 'CAL', number: 27 };

export function isTeamId(id: string): boolean {
  return TEAMS.some((t) => t.id === id);
}

/**
 * The grid for a race, player first. The player takes the chosen team's car and colours; that
 * team's driver sits out, and the house team (if not chosen) runs its reserve driver at the
 * pace of the team the player took, so the spread of the field stays the same.
 */
export function buildField(teamId: string): Team[] {
  const chosen = TEAMS.find((t) => t.id === teamId) ?? TEAMS.find((t) => t.id === PLAYER_TEAM_ID)!;
  const others = TEAMS.filter((t) => t.id !== chosen.id).map((t) =>
    t.id === PLAYER_TEAM_ID ? { ...t, driver: HOUSE_RESERVE, pace: chosen.pace } : t,
  );
  return [{ ...chosen, driver: PLAYER_DRIVER }, ...others];
}
