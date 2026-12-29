import { insideWorkshop, type BoardFactState, type BoardProbe } from '../../lib/workspace/board-fact.js';


export function boardFactOf(probe: BoardProbe, workshop: string | null): BoardFactState {
  if (!probe.workbench) return 'unknown';
  if (!probe.bar || !probe.open || !probe.drawn) return 'hidden';
  if (probe.board === '' || workshop === null) return 'unknown';
  return insideWorkshop(workshop, probe.board) ? 'workshop' : 'other';
}
