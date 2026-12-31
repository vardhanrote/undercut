import { Annotation, type LangGraphRunnableConfig } from '@langchain/langgraph';
import type { Features } from '@/lib/tactical/features';
import type { TacticalEvent } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import type { StrategistOutput } from './strategist/schema';
import type { RivalAnalystOutput } from './rivalAnalyst/schema';
import type { DrivingCoachOutput } from './drivingCoach/schema';
import type { TyreEnergyOutput } from './tyreEnergy/schema';
import type { RadioOut, Thought } from './types';

export type Specialist = 'strategist' | 'tyreEnergy' | 'rivalAnalyst' | 'drivingCoach';

export interface Reports {
  strategist?: StrategistOutput;
  tyreEnergy?: TyreEnergyOutput;
  rivalAnalyst?: RivalAnalystOutput;
  drivingCoach?: DrivingCoachOutput;
}

export const CrewState = Annotation.Root({
  event: Annotation<TacticalEvent>(),
  view: Annotation<TacticalView>(),
  features: Annotation<Features>(),
  /** Specialists the Race Engineer chose to consult for this event. */
  consult: Annotation<Specialist[]>(),
  reports: Annotation<Reports>({ reducer: (a, b) => ({ ...a, ...b }), default: () => ({}) }),
  thoughts: Annotation<Thought[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  radio: Annotation<RadioOut | null>(),
});

export type CrewStateType = typeof CrewState.State;
/** What a node returns: plain partial state (reducers merge reports and append thoughts). */
export interface CrewUpdate {
  features?: Features;
  consult?: Specialist[];
  reports?: Reports;
  thoughts?: Thought[];
  radio?: RadioOut | null;
}
export type CrewNode = (state: CrewStateType, config?: LangGraphRunnableConfig) => Promise<CrewUpdate>;
