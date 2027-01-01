import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { DebugStore } from '@dsh-workbench/shared/host-internal/diy';
import { join } from 'node:path';
import { BROWSER_SCREEN_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { artifactsDirOf } from '@/shared/api/host/diy/diy-artifacts';
import { actBrowser, SWEEP_TIMEOUT_MS } from './diy-browser-act';
import { wireOf } from './diy-browser';
import { bridgeOn } from './browser-door';
import { liveCaptureOf, stopLiveCapture, type LiveCaptures } from '@/shared/api/host/diy/diy-capture-live';
import { LOGS_STOP_SCRIPT, logsStopReadOf } from '../diy/diy-page-script-protocol';

export interface ObserverCleanup {
  readonly net: boolean;
  readonly logs: boolean;
}

export interface CleanupLog {
  warn?(message: string): void;
}

export async function stopObservers(
  ctx: DshHostContext,
  workspace: string | null | undefined,
  live: LiveCaptures,
  session: string = BROWSER_SCREEN_SESSION,
): Promise<ObserverCleanup> {
  const wire = wireOf(ctx);
  if (workspace === null || workspace === undefined || workspace === '' || bridgeOn(wire) === undefined) {
    return { net: false, logs: false };
  }
  const file = join(artifactsDirOf(workspace), `net-${session}.jsonl`);
  try {
    const [stopped, step] = await Promise.all([
      Promise.resolve(stopLiveCapture(live, file)),
      actBrowser(wire, session, { op: { kind: 'eval', script: LOGS_STOP_SCRIPT } }, SWEEP_TIMEOUT_MS),
    ]);
    return { net: stopped || !liveCaptureOf(live, file), logs: logsStopReadOf(step.payload).unhooked !== null };
  } catch (error) {
    ctx.logger?.warn?.(`结束阶段没能停下观察：${messageOf(error)}`);
    return { net: false, logs: false };
  }
}

export function withObserverCleanup(
  store: DebugStore,
  cleanup: (workspace: string | null) => Promise<ObserverCleanup>,
  logger?: CleanupLog | undefined,
): DebugStore {
  let pending: Promise<void> = Promise.resolve();
  let epoch = 0;

  const sweep = async (at: number, workspace: string | null): Promise<void> => {
    if (epoch !== at) {
      logger?.warn?.('结束阶段：已经有新的调试约定开始 —— 跳过收尾观察（新一场自行收尾）');
      return;
    }
    try {
      const out = await cleanup(workspace);
      if (!out.net || !out.logs) {
        logger?.warn?.(
          `结束阶段未能完成观察（网络 ${String(out.net)} / 日志 ${String(out.logs)}）—— ` +
            '网络观察最多 15 分钟后自动结束，日志钩子随页面刷新消失',
        );
      }
    } catch (error) {
      logger?.warn?.(`结束阶段收尾观察时抛出异常：${messageOf(error)}`);
    }
  };

  return {
    live: (now) => store.live(now),
    begin(pact) {
      epoch += 1;
      return store.begin(pact);
    },
    pause: (sessionId, now) => store.pause(sessionId, now),
    resume: (sessionId, now) => store.resume(sessionId, now),
    stop(sessionId, now) {
      const move = store.stop(sessionId, now);
      if (move.ok) {
        const at = epoch;
        const workspace = move.state.workspacePath;
        pending = pending.then(() => sweep(at, workspace));
      }
      return move;
    },
    settle: () => pending,
  };
}
