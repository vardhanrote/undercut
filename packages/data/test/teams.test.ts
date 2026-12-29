import { describe, expect, it } from 'vitest';
import { PLAYER_TEAM_ID, TEAMS, buildField, isTeamId } from '../src/teams';

describe('buildField', () => {
  it('puts the player first in the chosen team, with the rest of the grid behind', () => {
    const field = buildField('kestrel');
    expect(field).toHaveLength(TEAMS.length);
    expect(field[0]!.id).toBe('kestrel');
    expect(field[0]!.driver.code).toBe('YOU');
    expect(field[0]!.livery).toEqual(TEAMS.find((t) => t.id === 'kestrel')!.livery);
    expect(new Set(field.map((t) => t.id)).size).toBe(TEAMS.length);
  });

  it('gives the house team a reserve driver with the pace of the team the player took', () => {
    const field = buildField('halcyon');
    const house = field.find((t) => t.id === PLAYER_TEAM_ID)!;
    expect(house.driver.code).not.toBe('YOU');
    expect(house.pace).toBe(TEAMS.find((t) => t.id === 'halcyon')!.pace);
    expect(new Set(field.map((t) => t.driver.code)).size).toBe(TEAMS.length);
  });

  it('keeps the default grid when the player drives for the house team', () => {
    const field = buildField(PLAYER_TEAM_ID);
    expect(field.map((t) => t.id)).toEqual(TEAMS.map((t) => t.id));
    expect(field[0]!.driver.code).toBe('YOU');
  });

  it('falls back to the house team for an unknown id', () => {
    expect(buildField('nope')[0]!.id).toBe(PLAYER_TEAM_ID);
    expect(isTeamId('corvo')).toBe(true);
    expect(isTeamId('nope')).toBe(false);
  });
});
