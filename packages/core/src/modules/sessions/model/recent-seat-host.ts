import { randomUUID } from 'node:crypto';
import type {
  DshHostContext,
  DshSessionController,
  DshSessionReadFrame,
  DshSessionStatus,
  DshTypertGateway,
  DshWorkspaceRegistry,
  RouteTable,
} from '@dsh-workbench/shared/host';
import { RECENT_SEATS_ROUTE } from '@dsh-workbench/shared/contract/protocol/recent-seats';
import type { RecentSeatsSnapshot } from '@dsh-workbench/shared/contract/protocol/recent-seats';
import { createRecentSeatStore, type RecentSeatStore } from './recent-seat-store';
import {
  recentSeatInput,
  unreadSessions,
  type RecentSeatReading,
  type RecentSeatSummary,
  type RecentSeatWorkspace,
} from './recent-seat-observation';

export interface RecentSeatsMountOptions {
  readonly ctx: DshHostContext;
  readonly routes: RouteTable;
  readonly bump: (facts: readonly string[]) => void;
}

interface SessionSummaryPayload {
  readonly sessionId: unknown;
  readonly updatedAt: number;
  readonly blank: boolean;
  readonly origin?: string | undefined;
  readonly parentSessionId?: unknown;
  readonly running: boolean;
}

const PENDING_EVENTS: ReadonlySet<string> = new Set(['approval/request', 'user-questions/request']);
const PENDING_REFRESH_DELAY_MS = 25;

function sameSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false;
  for (const item of left) if (!right.has(item)) return false;
  return true;
}

function toSummary(item: SessionSummaryPayload): RecentSeatSummary {
  return {
    id: String(item.sessionId),
    updatedAt: item.updatedAt,
    blank: item.blank,
    ...(item.origin === undefined ? {} : { origin: item.origin }),
    ...(item.parentSessionId === undefined ? {} : { parentSessionId: String(item.parentSessionId) }),
    running: item.running,
  };
}

function readingOf(record: {
  readonly completedTurn: number;
  readonly readTurn: number;
  readonly manualUnread: boolean;
}): RecentSeatReading {
  return {
    completedTurn: record.completedTurn,
    readTurn: record.readTurn,
    manualUnread: record.manualUnread,
  };
}

export function recentSeatsHandler(store: RecentSeatStore): () => RecentSeatsSnapshot & { readonly ok: true } {
  return () => ({ ok: true, ...store.snapshot() });
}

interface EffectScope {
  effect(run: () => () => void, label: string): unknown;
}

function runWithAbort(scope: EffectScope, label: string, start: (signal: AbortSignal) => void): void {
  scope.effect(() => {
    const abort = new AbortController();
    start(abort.signal);
    return () => {
      abort.abort();
    };
  }, label);
}

function injectService<T>(
  ctx: DshHostContext,
  name: string,
  label: string,
  take: (scoped: DshHostContext) => T | undefined,
  start: (value: T, signal: AbortSignal) => void,
): void {
  ctx.inject([name], (scoped) => {
    const value = take(scoped);
    if (value === undefined) return;
    runWithAbort(scoped, label, (signal) => {
      start(value, signal);
    });
  });
}

export function mountRecentSeats(options: RecentSeatsMountOptions): RecentSeatStore {
  const { ctx, routes, bump } = options;
  const store = createRecentSeatStore({ epoch: randomUUID() });
  routes[RECENT_SEATS_ROUTE] = recentSeatsHandler(store);
  const summaries = new Map<string, RecentSeatSummary>();
  const running = new Map<string, boolean>();
  const activity = new Map<string, number>();
  const engaged = new Set<string>();
  const readings = new Map<string, RecentSeatReading>();
  const pending = new Set<string>();
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  const refreshPending = (): void => {
    const gateway = ctx.get('typertGateway') as DshTypertGateway | undefined;
    const next = new Set<string>();
    for (const event of gateway?.getPendingRemoteEvents() ?? []) {
      if (PENDING_EVENTS.has(event.event)) next.add(String(event.agentId));
    }
    if (sameSet(pending, next)) return;
    pending.clear();
    for (const id of next) pending.add(id);
    schedule();
  };

  type RegistryWorkspace = ReturnType<DshWorkspaceRegistry['list']>[number];

  const workspaceLabelOf = (registry: DshWorkspaceRegistry, workspace: RegistryWorkspace): string => {
    if (workspace.title !== '') return workspace.title;
    try {
      return registry.environments.mainDirectory(workspace.defaultEnvironmentId);
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-workbench] 读取工作区 ${String(workspace.id)} 主目录失败：${String(error)}`);
      return '';
    }
  };

  const recompute = (): void => {
    if (disposed) return;
    const registry = ctx.get('workspaceRegistry') as DshWorkspaceRegistry | undefined;
    const workspaces: RecentSeatWorkspace[] = registry === undefined
      ? []
      : registry.list().map((workspace) => ({
          workspaceId: String(workspace.id),
          label: workspaceLabelOf(registry, workspace),
          sessionIds: workspace.sessionIds.map(String),
        }));
    const archivedIds = new Set(registry === undefined ? [] : registry.archivedSessionIds.map(String));
    const input = recentSeatInput({
      workspaces,
      archivedIds,
      summaries,
      running,
      activity,
      engaged,
      unread: unreadSessions(readings),
      pending,
    });
    if (store.report(input).snapshotChanged) bump([RECENT_SEATS_ROUTE]);
  };

  function schedule(delay = 0): void {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      recompute();
    }, delay);
  }

  const mergeBaseline = (item: SessionSummaryPayload): void => {
    const next = toSummary(item);
    const existing = summaries.get(next.id);
    summaries.set(next.id, existing === undefined ? next : {
      ...next,
      updatedAt: Math.max(existing.updatedAt, next.updatedAt),
      blank: existing.blank,
      ...(existing.origin === undefined && next.origin !== undefined ? { origin: next.origin } : {}),
      ...(existing.parentSessionId === undefined && next.parentSessionId !== undefined
        ? { parentSessionId: next.parentSessionId }
        : {}),
      running: existing.running,
    });
    if (!running.has(next.id)) running.set(next.id, next.running);
    if (running.get(next.id) === true) engaged.add(next.id);
  };

  const loadSessions = async (controller: DshSessionController, signal: AbortSignal): Promise<void> => {
    let items: readonly SessionSummaryPayload[];
    try {
      items = (await controller.list({}, signal)).items;
    } catch (error) {
      if (!signal.aborted && !disposed) ctx.logger?.warn?.(`[dsh-workbench] 最近分组的会话基线没读成：${String(error)}`);
      return;
    }
    if (signal.aborted || disposed) return;
    for (const item of items) mergeBaseline(item);
    schedule();
  };

  const followReadings = async (status: DshSessionStatus, signal: AbortSignal): Promise<void> => {
    try {
      for await (const frame of status.follow(signal)) {
        if (signal.aborted || disposed) return;
        const next: DshSessionReadFrame = frame;
        if (next.type === 'baseline') {
          readings.clear();
          for (const item of next.items) readings.set(String(item.sessionId), readingOf(item));
        } else {
          readings.set(String(next.state.sessionId), readingOf(next.state));
        }
        schedule();
      }
    } catch (error) {
      if (!signal.aborted && !disposed) ctx.logger?.warn?.(`[dsh-workbench] 最近分组跟读未读记录中断：${String(error)}`);
    }
  };

  ctx.effect(() => () => {
    disposed = true;
    if (timer !== null) clearTimeout(timer);
    if (pendingTimer !== null) clearTimeout(pendingTimer);
    timer = null;
    pendingTimer = null;
  }, 'dsh-workbench: 最近分组停止重算');

  ctx.effect(() => {
    const offAdded = ctx.on?.('api-session/added', (summary) => {
      const next = toSummary(summary);
      summaries.set(next.id, next);
      running.set(next.id, next.running);
      if (next.running) engaged.add(next.id);
      schedule();
    });
    const offRemoved = ctx.on?.('api-session/removed', (sessionId) => {
      const id = String(sessionId);
      if (summaries.get(id)?.origin === 'subagent') {
        running.set(id, false);
      } else {
        summaries.delete(id);
        running.delete(id);
        activity.delete(id);
        engaged.delete(id);
      }
      schedule();
    });
    const offStatus = ctx.on?.('api-session/status', (sessionId, isRunning) => {
      const id = String(sessionId);
      running.set(id, isRunning);
      if (isRunning) engaged.add(id);
      schedule();
    });
    const offActivity = ctx.on?.('api-session/activity', (sessionId, updatedAt) => {
      const id = String(sessionId);
      activity.set(id, updatedAt);
      engaged.add(id);
      schedule();
    });
    const offPaused = ctx.on?.('agent/paused', () => {
      if (pendingTimer !== null) clearTimeout(pendingTimer);
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        refreshPending();
      }, PENDING_REFRESH_DELAY_MS);
    });
    const offResumed = ctx.on?.('agent/resumed', () => {
      refreshPending();
    });
    const offDomain = ctx.on?.('domain/changed', (change) => {
      if (change.domain !== 'workspace') return;
      schedule();
    });
    return () => {
      offAdded?.();
      offRemoved?.();
      offStatus?.();
      offActivity?.();
      offPaused?.();
      offResumed?.();
      offDomain?.();
    };
  }, 'dsh-workbench: 最近分组跟着会话/工作区/待处理/未读事件重算抢位');

  injectService(
    ctx,
    'sessionController',
    'dsh-workbench: 最近分组的会话基线',
    (scoped) => scoped.get('sessionController') as DshSessionController | undefined,
    (controller, signal) => {
      void loadSessions(controller, signal);
    },
  );
  injectService(
    ctx,
    'sessionStatus',
    'dsh-workbench: 最近分组跟读宿主未读记录',
    (scoped) => scoped.get('sessionStatus') as DshSessionStatus | undefined,
    (status, signal) => {
      void followReadings(status, signal);
    },
  );
  ctx.inject(['typertGateway'], () => {
    refreshPending();
  });
  return store;
}
