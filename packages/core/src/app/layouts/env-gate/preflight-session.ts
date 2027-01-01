import { createLifetime, type TimerFns } from '@/kernel/client/store-kit';
import type { ApiResponse, Query } from '@dsh-workbench/shared';
import type { PreflightSnapshot } from '@dsh-workbench/shared/host-internal/supply';
import { WAKE_BROWSER_ROUTE, type WakeBrowserReply } from '@dsh-workbench/shared/contract/protocol/preflight-wake';
import { PREFLIGHT_ROUTE } from '@dsh-workbench/shared/contract/protocol/host-routes';

export const PREFLIGHT_POLL_MS = 400;

export type PreflightPollAction = 'close' | 'hold' | 'wait';
export type PreflightWakeOutcome = 'connected' | 'browser-open' | 'no-browser' | 'failed';
export type PreflightExtensionsOutcome = 'opened' | 'failed';

export type PreflightSessionTimers = TimerFns;

export type PreflightRequest = <T>(
  route: string,
  query?: Query,
) => Promise<ApiResponse<T> | null>;

export interface PreflightSessionDeps {
  readonly request: PreflightRequest;
  readonly timers: PreflightSessionTimers;
  readonly onSnapshot: (snapshot: PreflightSnapshot) => PreflightPollAction;
  readonly onClose: () => void;
  readonly warn?: (message: string, error: unknown) => void;
  readonly now?: () => number;
}

export interface PreflightSession {
  start(): void;
  stop(): void;
  retryNow(): void;
  wakeBrowserNow(): Promise<PreflightWakeOutcome>;
  openExtensionsNow(): Promise<PreflightExtensionsOutcome>;
  rememberRetryTarget(target: string | undefined): void;
  readonly retried: number;
}

function createForcePlan(): {
  next(): { hard?: 1; only?: string };
  again(only?: string | undefined): void;
} {
  let asked: string | undefined;
  let hard = false;
  return {
    next() {
      const query = hard ? { hard: 1 as const } : asked === undefined ? {} : { only: asked };
      hard = false;
      asked = undefined;
      return query;
    },
    again(only?: string | undefined) {
      if (only === undefined) hard = true;
      else asked = only;
    },
  };
}

export function createPreflightSession(deps: PreflightSessionDeps): PreflightSession {
  const forcePlan = createForcePlan();
  const lifetime = createLifetime();
  let failures = 0;
  let timer: unknown;
  let lastRetryTarget: string | undefined;
  let retried = 0;
  const now = deps.now ?? (() => Date.now());

  const clearTimer = (): void => {
    if (timer === undefined) return;
    deps.timers.clearTimeout(timer);
    timer = undefined;
  };

  const schedule = (): void => {
    timer = deps.timers.setTimeout(() => {
      timer = undefined;
      void poll();
    }, PREFLIGHT_POLL_MS);
  };
  lifetime.onDispose(clearTimer);

  const unreachable = (message: string | undefined): PreflightSnapshot => ({
    phase: 'failed',
    at: now(),
    steps: [{ id: 'bridge', status: 'failed', ...(message === undefined ? {} : { detail: message }) }],
    ...(message === undefined ? {} : { error: message }),
    guidance: 'retry',
  });

  async function poll(): Promise<void> {
    if (lifetime.disposed) return;
    const response = await deps.request<PreflightSnapshot>(PREFLIGHT_ROUTE, forcePlan.next());
    if (lifetime.disposed) return;
    if (response === null || !response.ok) {
      failures += 1;
      if (failures === 1) {
        try {
          deps.onSnapshot(unreachable(response === null ? undefined : response.error?.message));
        } catch (error) {
          deps.warn?.('[workbench] 启动页降级卡没画出来', error);
        }
      }
      schedule();
      return;
    }
    let action: PreflightPollAction;
    try {
      action = deps.onSnapshot(response);
    } catch (error) {
      failures += 1;
      deps.warn?.('[workbench] 启动页快照没画出来，继续轮询', error);
      schedule();
      return;
    }
    failures = 0;
    if (action === 'close') {
      deps.onClose();
      return;
    }
    if (action === 'hold') return;
    schedule();
  }

  return {
    get retried() {
      return retried;
    },
    start() {
      lifetime.startOnce(() => {
        void poll();
      });
    },
    stop() {
      lifetime.dispose();
    },
    retryNow() {
      retried += 1;
      forcePlan.again(lastRetryTarget);
      void poll();
    },
    rememberRetryTarget(target) {
      lastRetryTarget = target;
    },
    async wakeBrowserNow() {
      const reply = await deps.request<WakeBrowserReply>(WAKE_BROWSER_ROUTE);
      if (reply === null || !reply.ok) return 'failed';
      if (reply.status === 'connected') {
        forcePlan.again();
        void poll();
        return 'connected';
      }
      if (reply.status === 'browser-open') return 'browser-open';
      if (reply.status === 'no-browser') return 'no-browser';
      return 'failed';
    },
    async openExtensionsNow() {
      const reply = await deps.request<WakeBrowserReply>(WAKE_BROWSER_ROUTE, { target: 'extensions' });
      if (reply === null || !reply.ok || reply.status !== 'browser-open') return 'failed';
      return 'opened';
    },
  };
}
