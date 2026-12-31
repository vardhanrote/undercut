import { END, START, Send, StateGraph } from '@langchain/langgraph';
import { engineerRoute, engineerSpeak } from './engineer/node';
import type { ModelGateway } from './models';
import { CrewState, type CrewStateType } from './state';
import { strategistNode } from './strategist/node';
import { rivalAnalystNode } from './rivalAnalyst/node';
import { drivingCoachNode } from './drivingCoach/node';
import { tyreEnergyNode } from './tyreEnergy/node';

/**
 * The live pit crew: the Race Engineer routes an event to the specialists it needs (in
 * parallel), then merges their reports into one radio message or none.
 *
 *   START -> engineerRoute -> [strategist, tyreEnergy, rivalAnalyst, drivingCoach] -> engineerSpeak -> END
 */
export function buildPitCrew(models: ModelGateway) {
  return new StateGraph(CrewState)
    .addNode('engineerRoute', engineerRoute)
    .addNode('strategist', strategistNode(models))
    .addNode('tyreEnergy', tyreEnergyNode(models))
    .addNode('rivalAnalyst', rivalAnalystNode(models))
    .addNode('drivingCoach', drivingCoachNode(models))
    .addNode('engineerSpeak', engineerSpeak(models))
    .addEdge(START, 'engineerRoute')
    .addConditionalEdges(
      'engineerRoute',
      (s: CrewStateType) => (s.consult.length ? s.consult.map((n) => new Send(n, s)) : 'engineerSpeak'),
      ['strategist', 'tyreEnergy', 'rivalAnalyst', 'drivingCoach', 'engineerSpeak'],
    )
    .addEdge('strategist', 'engineerSpeak')
    .addEdge('tyreEnergy', 'engineerSpeak')
    .addEdge('rivalAnalyst', 'engineerSpeak')
    .addEdge('drivingCoach', 'engineerSpeak')
    .addEdge('engineerSpeak', END)
    .compile();
}

export type PitCrew = ReturnType<typeof buildPitCrew>;
