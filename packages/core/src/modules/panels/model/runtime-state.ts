import { createLiveCaptures, type LiveCaptures } from '@/shared/api/host/diy/diy-capture-live';
import { createGatePassStore, type GatePassStore } from './diy/diy-gate';
import { createRecordSession, type RecordSession } from './diy-record/diy-record-tab';

/**
 * 一个 panels 插件实例的 DIY 运行时状态。
 * 只装属于这次挂载的状态；卸载时由 ctx.effect 调 dispose。
 */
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
