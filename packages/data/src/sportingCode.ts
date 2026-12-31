/**
 * The UNDERCUT Sporting Code: the game's own short rulebook (written for this project, not
 * copied from any real series). The Steward searches it (RAG) and must cite it in every ruling.
 */

export type Penalty = 'no_further_action' | 'warning' | 'time_5s' | 'time_10s' | 'drive_through';

export interface Article {
  /** "3.2" */
  id: string;
  chapter: string;
  title: string;
  text: string;
  /** Penalties a steward may give under this article (empty: definitions and procedure). */
  penalties: Penalty[];
}

export const PENALTY_LABEL: Record<Penalty, string> = {
  no_further_action: 'No further action',
  warning: 'Warning',
  time_5s: '5 second time penalty',
  time_10s: '10 second time penalty',
  drive_through: 'Drive-through penalty',
};

export const SPORTING_CODE: Article[] = [
  // 1. Principles
  { id: '1.1', chapter: 'Principles', title: 'Purpose of the stewards', text: 'The stewards review incidents after they happen, using the race recording and timing data. They decide whether a driver broke this code and, if so, what penalty applies. A ruling must name the article it relies on.', penalties: [] },
  { id: '1.2', chapter: 'Principles', title: 'Racing incident', text: 'Contact between cars is not always an offence. When neither driver is wholly or mainly to blame, for example two cars side by side with a proper overlap that touch while both stay within the track, the stewards record a racing incident and take no further action.', penalties: ['no_further_action'] },
  { id: '1.3', chapter: 'Principles', title: 'Consequence and severity', text: 'Penalties take account of the consequence of an offence. Contact that costs another driver a position, sends them off the track or makes them lose a large amount of speed is more serious than light contact with no effect on the race.', penalties: [] },
  { id: '1.4', chapter: 'Principles', title: 'Evidence', text: 'The stewards rely on positions, speeds and lateral movement taken from the recording around the moment of an incident. Where the evidence is unclear, the benefit of the doubt goes to the driver.', penalties: [] },

  // 2. Driving standards
  { id: '2.1', chapter: 'Driving standards', title: 'Causing a collision', text: 'A driver who is wholly or mainly to blame for a collision commits an offence. Running into the back of another car under braking or on a straight, when the car in front held its line, is causing a collision.', penalties: ['warning', 'time_5s', 'time_10s'] },
  { id: '2.2', chapter: 'Driving standards', title: 'Penalty guide for collisions', text: 'Light contact without consequence: warning. Contact that costs the other driver a position or forces them off the track: 5 seconds. A heavy impact (closing speed above about 30 km/h) with consequence: 10 seconds.', penalties: ['warning', 'time_5s', 'time_10s'] },
  { id: '2.3', chapter: 'Driving standards', title: 'Overtaking into a corner', text: 'A driver attacking on the inside into a corner is entitled to room only if their front wheels are at least level with the other car\'s mirrors before the turn-in point. A late lunge from too far back that hits the car ahead is causing a collision.', penalties: ['warning', 'time_5s', 'time_10s'] },
  { id: '2.4', chapter: 'Driving standards', title: 'Moving into a car alongside', text: 'A driver must leave at least a car\'s width to a car that is alongside. Steering towards a car that is already alongside, so that the two touch or the other car has to leave the track, is forcing another driver off the track.', penalties: ['warning', 'time_5s', 'time_10s'] },
  { id: '2.5', chapter: 'Driving standards', title: 'Defending', text: 'A driver may make one move to defend their position, and must not change direction again to block a car that is already alongside or closing under braking.', penalties: ['warning', 'time_5s'] },
  { id: '2.6', chapter: 'Driving standards', title: 'Rejoining the track', text: 'A driver who leaves the track must rejoin only when it is safe and without gaining a lasting advantage. Coming back onto the racing line into the path of another car, so that they touch, is an unsafe rejoin.', penalties: ['warning', 'time_5s', 'time_10s'] },
  { id: '2.7', chapter: 'Driving standards', title: 'Erratic driving', text: 'Driving that is unnecessarily slow, erratic or potentially dangerous to other drivers is not allowed at any time.', penalties: ['warning', 'time_5s', 'drive_through'] },

  // 3. Track limits
  { id: '3.1', chapter: 'Track limits', title: 'Track limits', text: 'The white lines at the track edges define the track. A car with all four wheels beyond a white line has left the track.', penalties: [] },
  { id: '3.2', chapter: 'Track limits', title: 'Lap times deleted', text: 'A lap on which a driver leaves the track is deleted from the timing and cannot count as a best lap.', penalties: [] },
  { id: '3.3', chapter: 'Track limits', title: 'Track limits warning', text: 'After a driver\'s third time beyond the track limits in a race, they are shown a warning flag. This is a warning, not a time penalty.', penalties: ['warning'] },
  { id: '3.4', chapter: 'Track limits', title: 'Track limits penalty', text: 'Each further time beyond the track limits after the warning (the fourth and every one after it) earns a 5 second time penalty, unless the driver was forced off by another car.', penalties: ['time_5s'] },
  { id: '3.5', chapter: 'Track limits', title: 'Leaving the track and gaining an advantage', text: 'A driver who overtakes another car by leaving the track must give the position back straight away, or the stewards may give a 5 second time penalty.', penalties: ['warning', 'time_5s'] },

  // 4. Pit lane
  { id: '4.1', chapter: 'Pit lane', title: 'Pit lane speed limit', text: 'The pit lane has a speed limit of 80 km/h between the entry and exit lines. Speeding in the pit lane earns a time penalty.', penalties: ['time_5s', 'drive_through'] },
  { id: '4.2', chapter: 'Pit lane', title: 'Pit entry and exit lines', text: 'Drivers must not cross the solid line at the pit entry or the pit exit.', penalties: ['warning', 'time_5s'] },
  { id: '4.3', chapter: 'Pit lane', title: 'Unsafe release', text: 'A team must not release a car from its pit box into the path of another car in the pit lane.', penalties: ['time_5s', 'time_10s'] },

  // 5. Flags and procedure
  { id: '5.1', chapter: 'Flags and procedure', title: 'Yellow flags', text: 'Under a yellow flag drivers must slow down and must not overtake until they pass the end of the incident.', penalties: ['time_5s', 'time_10s', 'drive_through'] },
  { id: '5.2', chapter: 'Flags and procedure', title: 'Blue flags', text: 'A driver about to be lapped must let the faster car past at the first safe opportunity.', penalties: ['warning', 'time_5s'] },
  { id: '5.3', chapter: 'Flags and procedure', title: 'Starting procedure', text: 'Cars must not move before the start lights go out. A false start earns a time penalty.', penalties: ['time_5s', 'drive_through'] },

  // 6. Penalties
  { id: '6.1', chapter: 'Penalties', title: 'Time penalties', text: 'A time penalty given during or after the race is added to the driver\'s race time, and the classification is recalculated.', penalties: [] },
  { id: '6.2', chapter: 'Penalties', title: 'Warnings', text: 'A warning is recorded against the driver and carries no time penalty.', penalties: [] },
  { id: '6.3', chapter: 'Penalties', title: 'Only one penalty per incident', text: 'A driver receives at most one penalty for a single incident, under the most relevant article.', penalties: [] },
];

export const ARTICLE_BY_ID = new Map(SPORTING_CODE.map((a) => [a.id, a]));

/** The text an article is searched by (and embedded as). */
export function articleText(a: Article): string {
  return `${a.id} ${a.title}. ${a.text}`;
}
