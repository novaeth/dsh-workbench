import { recordOpenGapsOf } from '../diy-record/diy-record-text';
import type { RecordFlowPort } from '../diy-record/record-flow-port';
import type { DiyFlowRuns } from './runs';

export function recordFlowOf(runs: DiyFlowRuns): RecordFlowPort {
  return {
    flowOf: (session) => {
      const flow = runs.flowOf(session);
      return flow === null ? null : { id: flow.id };
    },
    stepOf: (session) => {
      const step = runs.stepOf(session);
      return step === null ? null : { id: step.id, ...(step.title === undefined ? {} : { title: step.title }) };
    },
    start: (session) => {
      if (runs.flowOf(session) !== null) return;
      runs.start(session, { destination: 'write-record' });
    },
    advance: async (session, value) => {
      await runs.advance(session, value);
    },
    finish: async (session) => {
      await runs.advance(session, { done: true });
    },
    gaps: (session) => recordOpenGapsOf(runs.valuesOf(session)),
  };
}
