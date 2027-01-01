import type { TimerFns } from '@/kernel/client/store-kit';
import type {
  SessionSearchFrame,
  SessionSearchItem,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import {
  SESSION_SEARCH_RESULT_LIMIT,
  sessionSearchHits,
  type SessionSearch,
  type SessionSearchHits,
} from '@/modules/sessions';
import { armTimer, cancelTimer, createListeners, createTimerSlot, createLifetime } from '@/kernel/client/store-kit';

export type SessionSearchStatus = 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';

type DoneFrame = Extract<SessionSearchFrame, { type: 'done' }>;

interface SearchScope {
  readonly query: string;
  readonly workspaceId: string | undefined;
}

export interface SessionSearchContext {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedSet: ReadonlySet<string>;
  readonly engaged: ReadonlySet<string>;
}

interface RemoteSearch {
  readonly scope: SearchScope;
  readonly status: SessionSearchStatus;
  readonly items: readonly SessionSearchItem[];
  readonly hasMore: boolean;
  readonly complete: boolean;
  readonly progress?: DoneFrame['progress'];
}

interface PageState {
  readonly scope: SearchScope;
  readonly limit: number;
  readonly before?: readonly SessionSearchItem[] | undefined;
}

export interface SessionSearchLimits {
  readonly pageSize: number;
  readonly debounceMs: number;
  readonly retryMs: number;
  readonly retryMaxMs: number;
  readonly autoPages: number;
}

export const SESSION_SEARCH_LIMITS: SessionSearchLimits = {
  pageSize: SESSION_SEARCH_RESULT_LIMIT,
  debounceMs: 150,
  retryMs: 2000,
  retryMaxMs: 30000,
  autoPages: 3,
};

export type SessionSearchTimers = TimerFns;

export interface SessionSearchSessionDeps {
  readonly searchSessions: SessionSearch;
  readonly timers: SessionSearchTimers;
  readonly limits?: Partial<SessionSearchLimits> | undefined;
}

export interface SessionSearchSnapshot {
  readonly searching: boolean;
  readonly query: string;
  readonly workspaceId: string | undefined;
  readonly status: SessionSearchStatus;
  readonly loading: boolean;
  readonly pending: boolean;
  readonly indexing: boolean;
  readonly skeleton: boolean;
  readonly more: boolean;
  readonly hits: SessionSearchHits;
}

export interface SessionSearchView extends SessionSearchSnapshot {
  readonly showMore: () => void;
}

export interface SessionSearchScope {
  readonly workspaceId: string | undefined;
  readonly query: string;
}

export interface SessionSearchSession {
  setContext(context: SessionSearchContext): void;
  setScope(scope: SessionSearchScope): void;
  loadMore(): void;
  snapshot(): SessionSearchSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

const EMPTY_ITEMS: readonly SessionSearchItem[] = [];

const EMPTY_CONTEXT: SessionSearchContext = {
  workspaces: [],
  list: { byId: {}, projectionsBySession: {} },
  archivedSet: new Set(),
  engaged: new Set(),
};

export function createSessionSearchSession(deps: SessionSearchSessionDeps): SessionSearchSession {
  const limits: SessionSearchLimits = { ...SESSION_SEARCH_LIMITS, ...deps.limits };
  const listeners = createListeners();
  let context: SessionSearchContext = EMPTY_CONTEXT;
  let scope: SearchScope = { query: '', workspaceId: undefined };
  let remote: RemoteSearch | null = null;
  let page: PageState = { scope, limit: limits.pageSize };
  let auto = { key: '', count: 0 };
  let controller: AbortController | null = null;
  const timer = createTimerSlot();
  const lifetime = createLifetime();
  let cached: SessionSearchSnapshot | null = null;

  const scopeKeyOf = (value: SearchScope): string => `${value.workspaceId ?? ''}\u0000${value.query}`;

  const remoteForScope = (): RemoteSearch => {
    if (remote !== null && remote.scope === scope) return remote;
    return {
      scope,
      status: scope.query === '' ? 'idle' : 'loading',
      items: EMPTY_ITEMS,
      hasMore: false,
      complete: true,
    };
  };

  const currentLimit = (): number => (page.scope === scope ? page.limit : limits.pageSize);

  const compute = (): SessionSearchSnapshot => {
    const currentRemote = remoteForScope();
    const limit = currentLimit();
    const workspaces =
      scope.workspaceId === undefined
        ? []
        : context.workspaces.filter((workspace) => workspace.workspaceId === scope.workspaceId);
    const hits = sessionSearchHits({
      workspaces,
      list: context.list,
      archivedIds: context.archivedSet,
      engaged: context.engaged,
      query: scope.query,
      items: currentRemote.items,
      limit,
      hasMore: currentRemote.hasMore,
    });
    const searching = scope.query !== '';
    const loading = searching && currentRemote.status === 'loading';
    const pending = searching && (currentRemote.status === 'loading' || currentRemote.status === 'idle');
    const indexing =
      searching &&
      !currentRemote.complete &&
      (currentRemote.progress?.state ?? 'indexing') === 'indexing';
    const skeleton = loading || indexing || hits.hasMore;
    const more = !loading && hits.hasMore;
    return {
      searching,
      query: scope.query,
      workspaceId: scope.workspaceId,
      status: currentRemote.status,
      loading,
      pending,
      indexing,
      skeleton,
      more,
      hits,
    };
  };

  const notify = (): void => {
    listeners.notify();
  };

  function publish(): void {
    cached = compute();
    notify();
    advanceAuto();
  }

  function setRemote(next: (previous: RemoteSearch | null) => RemoteSearch): void {
    remote = next(remote);
    if (!lifetime.disposed) publish();
  }

  const clearWait = (): void => {
    cancelTimer(timer, (handle) => deps.timers.clearTimeout(handle));
    if (controller !== null) {
      controller.abort();
      controller = null;
    }
  };

  function beginSearch(): void {
    clearWait();
    if (lifetime.disposed) return;
    if (scope.query === '' || scope.workspaceId === undefined) return;
    const activeScope = scope;
    const activeController = new AbortController();
    controller = activeController;
    const base = { query: activeScope.query };
    const expanded = page.scope === activeScope && page.before !== undefined;
    const before = page.scope === activeScope ? page.before : undefined;
    const seen = before?.map((item) => item.sessionId);
    setRemote((previous) => {
      if (expanded && previous !== null && previous.scope === activeScope) {
        return { ...previous, status: 'loading' };
      }
      return { scope: activeScope, status: 'loading', items: EMPTY_ITEMS, hasMore: false, complete: true };
    });
    if (activeController.signal.aborted || lifetime.disposed) return;
    let windowItems: readonly SessionSearchItem[] = [];
    const retry = {
      delay: limits.retryMs,
      max: limits.retryMaxMs,
    };
    const run = async (refresh: boolean): Promise<boolean> => {
      const fresh = new Map<string, SessionSearchItem>();
      const frames = deps.searchSessions(
        {
          ...base,
          archived: 'exclude',
          ...(seen === undefined ? {} : { expanded: true, seen }),
          ...(refresh || expanded ? { continuation: true } : {}),
        },
        activeController.signal,
      );
      for await (const frame of frames) {
        if (activeController.signal.aborted || lifetime.disposed) return true;
        if (frame.type === 'matches') {
          for (const item of frame.items) fresh.set(item.sessionId, item);
          if (!refresh && !expanded) {
            setRemote(() => ({
              scope: activeScope,
              status: 'loading',
              items: [...fresh.values()],
              hasMore: false,
              complete: true,
            }));
          }
          continue;
        }
        const retained: SessionSearchItem[] = [];
        for (const item of windowItems) {
          const updated = fresh.get(item.sessionId);
          if (updated === undefined) {
            retained.push(item);
            continue;
          }
          retained.push(updated);
          fresh.delete(item.sessionId);
        }
        windowItems = [...retained, ...fresh.values()];
        setRemote(() => ({
          scope: activeScope,
          status: frame.available ? 'ready' : 'unavailable',
          items: [...(before ?? []), ...windowItems],
          hasMore: frame.hasMore && windowItems.length > 0,
          complete: frame.complete,
          ...(frame.progress === undefined ? {} : { progress: frame.progress }),
        }));
        return frame.complete || (frame.progress !== undefined && frame.progress.state !== 'indexing');
      }
      return true;
    };
    const schedule = (refresh: boolean, delay: number): void => {
      if (lifetime.disposed || activeController.signal.aborted) return;
      armTimer(timer, (fire, ms) => deps.timers.setTimeout(fire, ms), delay, () => {
        if (activeController.signal.aborted || lifetime.disposed) return;
        void run(refresh).then(
          (complete) => {
            if (complete || activeController.signal.aborted || lifetime.disposed) return;
            schedule(true, retry.delay);
            retry.delay = Math.min(retry.delay * 2, retry.max);
          },
          () => {
            if (activeController.signal.aborted || lifetime.disposed) return;
            setRemote((previous) =>
              previous !== null && previous.scope === activeScope
                ? { ...previous, status: 'error', complete: true, hasMore: false }
                : { scope: activeScope, status: 'error', items: EMPTY_ITEMS, hasMore: false, complete: true },
            );
          },
        );
      });
    };
    schedule(false, expanded ? 0 : limits.debounceMs);
  }

  function advanceAuto(): void {
    if (lifetime.disposed) return;
    const key = scopeKeyOf(scope);
    if (auto.key !== key) auto = { key, count: 0 };
    if (scope.query === '' || scope.workspaceId === undefined) return;
    if (page.scope !== scope) return;
    const currentRemote = remoteForScope();
    if (currentRemote.status !== 'ready' || !currentRemote.hasMore) return;
    const view = cached ?? compute();
    if (view.hits.hits.length >= currentLimit()) return;
    if (auto.count >= limits.autoPages) return;
    auto.count += 1;
    const nextBefore = currentRemote.items;
    const previousBefore = page.before;
    page = { scope, limit: page.limit + limits.pageSize, before: nextBefore };
    if (nextBefore !== previousBefore) beginSearch();
    else publish();
  }

  const applyScope = (next: SessionSearchScope): void => {
    const query = next.query.trim();
    if (query === scope.query && next.workspaceId === scope.workspaceId) return;
    scope = { query, workspaceId: next.workspaceId };
    if (page.scope !== scope) page = { scope, limit: limits.pageSize };
    const key = scopeKeyOf(scope);
    if (auto.key !== key) auto = { key, count: 0 };
    cached = null;
    beginSearch();
    if (!lifetime.disposed && cached === null) publish();
  };

  const loadMore = (): void => {
    if (lifetime.disposed) return;
    const view = cached ?? compute();
    if (view.loading) return;
    const currentRemote = remoteForScope();
    const current = page.scope === scope ? page : { scope, limit: limits.pageSize };
    const previousBefore = current.before;
    page = {
      scope,
      limit: current.limit + limits.pageSize,
      before: currentRemote.hasMore ? currentRemote.items : current.before,
    };
    if (page.before !== previousBefore) beginSearch();
    else publish();
  };

  const setContext = (next: SessionSearchContext): void => {
    if (lifetime.disposed) return;
    context = next;
    publish();
  };

  lifetime.onDispose(() => {
    clearWait();
    listeners.clear();
  });

  return {
    setContext,
    setScope: applyScope,
    loadMore,
    snapshot() {
      if (cached === null) cached = compute();
      return cached;
    },
    subscribe: listeners.subscribe,
    dispose() {
      lifetime.dispose();
    },
  };
}
