import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { createLifetime } from '@dsh-workbench/shared/host';
import { createLiveCaptures, type LiveCaptures } from '@/shared/api/host/diy/diy-capture-live';
import { createHeldNotices, type HeldNotices } from '@/shared/api/host/diy/held-notices';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import { createWaitNoticers, type WaitNoticers } from '@/shared/api/host/unit/long-task-notice';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { providePort } from '@/kernel/host/host-ports';
import { createGatePassStore, type GatePassStore } from './diy/diy-gate';
import { createRecordSession, type RecordSession } from './diy-record/diy-record-tab';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export const WORKBENCH_STATE = 'workbenchRuntimeState';

export interface WorkbenchState {
  readonly gates: GatePassStore;
  readonly live: LiveCaptures;
  readonly record: RecordSession;
  readonly held: HeldNotices;
  readonly noticers: WaitNoticers;
  dispose(): void;
}

declare module '@/kernel/host/host-ports' {
  interface HostPorts {
    [WORKBENCH_STATE]: WorkbenchState;
  }
}

export interface WorkbenchStateOptions {
  readonly logger?: { warn?(message: string): void } | undefined;
  readonly fallbackHeld?: HeldNotices | undefined;
}

export function createWorkbenchState(options: WorkbenchStateOptions = {}): WorkbenchState {
  const gates = createGatePassStore();
  const live = createLiveCaptures();
  const record = createRecordSession();
  const held = createHeldNotices();
  const fallbackHeld = options.fallbackHeld;
  const noticers = createWaitNoticers(held);
  const lifetime = createLifetime();
  const quiet = (what: string, run: () => void): void => {
    try {
      run();
    } catch (error) {
      hostLogOf(options).warn(`卸载时${what}失败：${messageOf(error)}`);
    }
  };
  lifetime.onDispose(() => {
    quiet('停掉 live capture', () => {
      live.stopAll();
    });
    quiet('释放录制句柄', () => {
      record.forget();
    });
    quiet('转交待投递通知', () => {
      held.flushInto(fallbackHeld ?? createHeldNotices());
    });
    quiet('清空长任务提醒', () => {
      noticers.clear();
    });
    quiet('清空发布门禁', () => {
      gates.clear();
    });
  });
  return {
    gates,
    live,
    record,
    held,
    noticers,
    dispose(): void {
      lifetime.dispose();
    },
  };
}

export type DiyState = WorkbenchState;

export const createDiyState = createWorkbenchState;

export function mountWorkbenchState(
  ctx: DshHostContext,
  options: WorkbenchStateOptions = {},
): WorkbenchState {
  const state = createWorkbenchState({ ...options, fallbackHeld: options.fallbackHeld ?? hostRuntimeOf(ctx).heldNotices });
  providePort(ctx, WORKBENCH_STATE, state);
  ctx.effect(() => () => state.dispose(), 'dsh-workbench: 卸载时收起插件实例状态');
  return state;
}
