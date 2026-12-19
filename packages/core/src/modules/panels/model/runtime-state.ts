import { createLiveCaptures, type LiveCaptures } from '@/shared/api/host/diy/diy-capture-live';
import { createGatePassStore, type GatePassStore } from './diy/diy-gate';
import { createRecordSession, type RecordSession } from './diy-record/diy-record-tab';

export interface DiyState {
  readonly gates: GatePassStore;
  readonly live: LiveCaptures;
  readonly record: RecordSession;
  dispose(): void;
}

export function createDiyState(): DiyState {
  const gates = createGatePassStore();
  const live = createLiveCaptures();
  const record = createRecordSession();
  return {
    gates,
    live,
    record,
    dispose(): void {
      live.stopAll();
      record.forget();
      gates.clear();
    },
  };
}
