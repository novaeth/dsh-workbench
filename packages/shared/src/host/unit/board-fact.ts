import { boardOfProbe, type BoardFactState, type BoardProbe } from '../../lib/workspace/board-fact.js';


export function boardFactOf(probe: BoardProbe, workshop: string | null): BoardFactState {
  return boardOfProbe(probe, workshop).fact;
}
