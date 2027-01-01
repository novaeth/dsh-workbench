import { createLifetime } from '@dsh-workbench/shared/host';
import { randomUUID } from 'node:crypto';
import type { RecentSeatRow, RecentSeatsSnapshot } from '@dsh-workbench/shared';
import type { DshHostContext, DshSessionController, DshSessionReadFrame, DshSessionStatus, DshTypertGateway, DshWorkspaceRegistry } from '@dsh-workbench/shared/host-internal/dsh';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { workspaceLabelOf } from '@dsh-workbench/shared/host-internal/workspace';
import { RECENT_SEATS_ROUTE } from '@dsh-workbench/shared/contract/protocol/recent-seats';
import { sessionGroupEntriesOf, type SessionGroupWorkspace } from './session-groups';
import { sessionAdmittedOf } from './session-admission';
import {
  EMPTY_RECENT_SEATS,
  sameSeatOrder,
  sameSeatRows,
  syncRecentSeats,
  type RecentActivity,
  type RecentSeatCandidate,
  type RecentSeatState,
  type RecentSeatsInput,
} from './recent-seats';
import { systemTimers } from '@dsh-workbench/shared/host-internal/runtime';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

type RecentSeatWorkspace = SessionGroupWorkspace;

interface RecentSeatSummary {
  readonly id: string;
  readonly updatedAt: number;
  readonly blank: boolean;
  readonly origin?: string | undefined;
  readonly parentSessionId?: string | undefined;
  readonly running: boolean;
}

interface RecentSeatReading {
  readonly completedTurn: number;
  readonly readTurn: number;
  readonly manualUnread: boolean;
}

interface RecentSeatObservation {
  readonly workspaces: readonly RecentSeatWorkspace[];
  readonly archivedIds: ReadonlySet<string>;
  readonly summaries: ReadonlyMap<string, RecentSeatSummary>;
  readonly running: ReadonlyMap<string, boolean>;
  readonly activity: ReadonlyMap<string, number>;
  readonly engaged: ReadonlySet<string>;
  readonly unread: ReadonlySet<string>;
  readonly pending: ReadonlySet<string>;
}

function unreadSessions(readings: ReadonlyMap<string, RecentSeatReading>): ReadonlySet<string> {
  const unread = new Set<string>();
  for (const [id, record] of readings) {
    if (record.manualUnread || record.completedTurn > record.readTurn) unread.add(id);
  }
  return unread;
}

function recentSeatInput(observation: RecentSeatObservation): RecentSeatsInput {
  const candidates = sessionGroupEntriesOf({
    workspaces: observation.workspaces,
    archivedIds: observation.archivedIds,
    admitted: (id) => {
      const summary = observation.summaries.get(id);
      return summary !== undefined && sessionAdmittedOf({
        origin: summary.origin,
        blank: summary.blank,
        engaged: observation.engaged.has(id),
      });
    },
    unassignedIds: [...observation.summaries.keys()],
  });
  const runningOf = (id: string): boolean =>
    observation.running.get(id) ?? observation.summaries.get(id)?.running ?? false;
  const childrenRunning = new Set<string>();
  for (const summary of observation.summaries.values()) {
    if (summary.parentSessionId !== undefined && runningOf(summary.id)) childrenRunning.add(summary.parentSessionId);
  }
  const seatCandidates: RecentSeatCandidate[] = [];
  const rows: Record<string, RecentSeatRow> = {};
  const active: Record<string, RecentActivity> = {};
  for (const entry of candidates) {
    rows[entry.id] = entry.ungrouped === true
      ? { workspaceId: null, workspace: '' }
      : { workspaceId: entry.workspaceId, workspace: entry.workspace };
    const summary = observation.summaries.get(entry.id);
    if (summary === undefined) continue;
    seatCandidates.push({
      id: entry.id,
      updatedAt: Math.max(summary.updatedAt, observation.activity.get(entry.id) ?? 0),
    });
    const flags: RecentActivity = {
      pending: observation.pending.has(entry.id),
      unread: observation.unread.has(entry.id),
      running: runningOf(entry.id) || childrenRunning.has(entry.id),
    };
    if (flags.pending || flags.unread || flags.running) active[entry.id] = flags;
  }
  return { candidates: seatCandidates, active, rows, engaged: [...observation.engaged].sort() };
}

interface RecentSeatStoreResult {
  readonly snapshot: RecentSeatsSnapshot;
  readonly orderChanged: boolean;
  readonly snapshotChanged: boolean;
}

interface RecentSeatStore {
  snapshot(): RecentSeatsSnapshot;
  report(input: RecentSeatsInput): RecentSeatStoreResult;
}

function rowsOf(
  order: readonly string[],
  rows: Readonly<Record<string, RecentSeatRow>> | undefined,
): Readonly<Record<string, RecentSeatRow>> {
  const out: Record<string, RecentSeatRow> = {};
  for (const id of order) {
    const row = rows?.[id];
    if (row !== undefined) out[id] = row;
  }
  return out;
}

function createRecentSeatStore(options: {
  readonly epoch: string;
  readonly initial?: RecentSeatState | undefined;
}): RecentSeatStore {
  const epoch = options.epoch;
  let state = options.initial ?? EMPTY_RECENT_SEATS;
  let snapshot: RecentSeatsSnapshot = { epoch, order: state.order, rows: {}, engaged: [] };
  return {
    snapshot: () => snapshot,
    report(input) {
      const next = syncRecentSeats(state, input);
      const orderChanged = !sameSeatOrder(state.order, next.order);
      const rows = rowsOf(next.order, input.rows);
      const rowsChanged = !sameSeatRows(snapshot.rows, rows);
      const engaged = input.engaged ?? [];
      const engagedChanged = !sameEngaged(snapshot.engaged, engaged);
      if (next === state && !rowsChanged && !engagedChanged) {
        return { snapshot, orderChanged: false, snapshotChanged: false };
      }
      state = next;
      if (orderChanged || rowsChanged || engagedChanged) {
        snapshot = { epoch, order: next.order, rows, engaged };
        return { snapshot, orderChanged, snapshotChanged: true };
      }
      return { snapshot, orderChanged: false, snapshotChanged: false };
    },
  };
}

interface RecentSeatsMountOptions {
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

function sameEngaged(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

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

function recentSeatsHandler(store: RecentSeatStore): () => RecentSeatsSnapshot & { readonly ok: true } {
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

export function mountRecentSeats(options: RecentSeatsMountOptions): void {
  const { ctx, routes, bump } = options;
  const store = createRecentSeatStore({ epoch: randomUUID() });
  routes[RECENT_SEATS_ROUTE] = recentSeatsHandler(store);
  const summaries = new Map<string, RecentSeatSummary>();
  const running = new Map<string, boolean>();
  const activity = new Map<string, number>();
  const engaged = new Set<string>();
  const readings = new Map<string, RecentSeatReading>();
  const pending = new Set<string>();
  const lifetime = createLifetime();
  let timer: unknown | null = null;
  let pendingTimer: unknown | null = null;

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

  const workspaceLabelAt = (registry: DshWorkspaceRegistry, workspace: RegistryWorkspace): string => {
    if (workspace.title.trim() !== '') return workspaceLabelOf({ path: '', title: workspace.title });
    try {
      const path = registry.environments.mainDirectory(workspace.defaultEnvironmentId);
      return workspaceLabelOf({ path, title: workspace.title });
    } catch (error) {
      hostLogOf(ctx).warn(`读取工作区 ${String(workspace.id)} 主目录失败：${String(error)}`);
      return '';
    }
  };

  const recompute = (): void => {
    if (lifetime.disposed) return;
    const registry = ctx.get('workspaceRegistry') as DshWorkspaceRegistry | undefined;
    const workspaces: RecentSeatWorkspace[] = registry === undefined
      ? []
      : registry.list().map((workspace) => ({
          workspaceId: String(workspace.id),
          label: workspaceLabelAt(registry, workspace),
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
    if (lifetime.disposed || timer !== null) return;
    timer = systemTimers.setTimeout(() => {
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
      if (!signal.aborted && !lifetime.disposed) hostLogOf(ctx).warn(`最近分组的会话基线没读成：${String(error)}`);
      return;
    }
    if (signal.aborted || lifetime.disposed) return;
    for (const item of items) mergeBaseline(item);
    schedule();
  };

  const followReadings = async (status: DshSessionStatus, signal: AbortSignal): Promise<void> => {
    try {
      for await (const frame of status.follow(signal)) {
        if (signal.aborted || lifetime.disposed) return;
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
      if (!signal.aborted && !lifetime.disposed) hostLogOf(ctx).warn(`最近分组跟读未读记录中断：${String(error)}`);
    }
  };

  lifetime.onDispose(() => {
    if (timer !== null) systemTimers.clearTimeout(timer);
    if (pendingTimer !== null) systemTimers.clearTimeout(pendingTimer);
    timer = null;
    pendingTimer = null;
  });
  ctx.effect(() => () => lifetime.dispose(), 'dsh-workbench: 最近分组停止重算');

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
      if (pendingTimer !== null) systemTimers.clearTimeout(pendingTimer);
      pendingTimer = systemTimers.setTimeout(() => {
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
}
