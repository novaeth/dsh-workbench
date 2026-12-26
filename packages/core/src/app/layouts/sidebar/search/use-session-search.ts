import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SessionSearchFrame, SessionSearchItem, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  SESSION_SEARCH_RESULT_LIMIT,
  sessionSearchHits,
  type SessionSearch,
  type SessionSearchHits,
} from '@/modules/sessions';

const SEARCH_DEBOUNCE_MS = 150;
const SEARCH_RETRY_MS = 2000;
const SEARCH_RETRY_MAX_MS = 30000;
const SEARCH_AUTO_PAGES = 3;

type SearchStatus = 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
type DoneFrame = Extract<SessionSearchFrame, { type: 'done' }>;

interface SearchScope {
  readonly query: string;
  readonly workspaceId: string | undefined;
}

interface RemoteSearch {
  readonly scope: SearchScope;
  readonly status: SearchStatus;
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

const EMPTY_ITEMS: readonly SessionSearchItem[] = [];

export interface SessionSearchInput {
  readonly workspaceId: string | undefined;
  readonly query: string;
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedSet: ReadonlySet<string>;
  readonly searchSessions: SessionSearch;
}

export interface SessionSearchView {
  readonly searching: boolean;
  readonly query: string;
  readonly status: SearchStatus;
  readonly loading: boolean;
  readonly pending: boolean;
  readonly indexing: boolean;
  readonly skeleton: boolean;
  readonly more: boolean;
  readonly hits: SessionSearchHits;
  readonly showMore: () => void;
}

export function useSessionSearch(input: SessionSearchInput): SessionSearchView {
  const { workspaceId, query, workspaces, list, archivedSet, searchSessions } = input;
  const normalizedQuery = query.trim();
  const pageSize = SESSION_SEARCH_RESULT_LIMIT;
  const scope = useMemo<SearchScope>(
    () => ({ query: normalizedQuery, workspaceId }),
    [normalizedQuery, workspaceId],
  );
  const [remote, setRemote] = useState<RemoteSearch | null>(null);
  const [page, setPage] = useState<PageState>(() => ({ scope, limit: pageSize }));

  if (page.scope !== scope) setPage({ scope, limit: pageSize });

  const before = page.scope === scope ? page.before : undefined;
  const limit = page.scope === scope ? page.limit : pageSize;

  useEffect(() => {
    if (normalizedQuery === '' || workspaceId === undefined) return undefined;
    const controller = new AbortController();
    const base = { query: normalizedQuery };
    const expanded = before !== undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRemote((previous) => {
      if (expanded && previous !== null && previous.scope === scope) {
        return { ...previous, status: 'loading' };
      }
      return { scope, status: 'loading', items: EMPTY_ITEMS, hasMore: false, complete: true };
    });
    const seen = before?.map((item) => item.sessionId);
    let windowItems: readonly SessionSearchItem[] = [];
    const retry = {
      delay: Math.min(SEARCH_RETRY_MS, SEARCH_RETRY_MAX_MS),
      max: SEARCH_RETRY_MAX_MS,
    };
    const run = async (refresh: boolean): Promise<boolean> => {
      const fresh = new Map<string, SessionSearchItem>();
      const frames = searchSessions(
        {
          ...base,
          archived: 'exclude',
          ...(seen === undefined ? {} : { expanded: true, seen }),
          ...(refresh || expanded ? { continuation: true } : {}),
        },
        controller.signal,
      );
      for await (const frame of frames) {
        if (controller.signal.aborted) return true;
        if (frame.type === 'matches') {
          for (const item of frame.items) fresh.set(item.sessionId, item);
          if (!refresh && !expanded) {
            setRemote({
              scope,
              status: 'loading',
              items: [...fresh.values()],
              hasMore: false,
              complete: true,
            });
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
        setRemote({
          scope,
          status: frame.available ? 'ready' : 'unavailable',
          items: [...(before ?? []), ...windowItems],
          hasMore: frame.hasMore && windowItems.length > 0,
          complete: frame.complete,
          ...(frame.progress === undefined ? {} : { progress: frame.progress }),
        });
        return frame.complete || (frame.progress !== undefined && frame.progress.state !== 'indexing');
      }
      return true;
    };
    let timer = 0;
    const schedule = (refresh: boolean, delay: number): void => {
      timer = window.setTimeout(() => {
        void run(refresh).then(
          (complete) => {
            if (complete || controller.signal.aborted) return;
            schedule(true, retry.delay);
            retry.delay = Math.min(retry.delay * 2, retry.max);
          },
          () => {
            if (controller.signal.aborted) return;
            setRemote((previous) =>
              previous !== null && previous.scope === scope
                ? { ...previous, status: 'error', complete: true, hasMore: false }
                : { scope, status: 'error', items: EMPTY_ITEMS, hasMore: false, complete: true },
            );
          },
        );
      }, delay);
    };
    schedule(false, expanded ? 0 : SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [normalizedQuery, workspaceId, searchSessions, before, scope]);

  const currentRemote: RemoteSearch =
    remote !== null && remote.scope === scope
      ? remote
      : {
          scope,
          status: normalizedQuery === '' ? 'idle' : 'loading',
          items: EMPTY_ITEMS,
          hasMore: false,
          complete: true,
        };

  const scopedWorkspaces = useMemo(
    () =>
      workspaceId === undefined
        ? []
        : workspaces.filter((workspace) => workspace.workspaceId === workspaceId),
    [workspaces, workspaceId],
  );

  const hits = useMemo(
    () =>
      sessionSearchHits({
        workspaces: scopedWorkspaces,
        list,
        archivedIds: archivedSet,
        query: normalizedQuery,
        items: currentRemote.items,
        limit,
        hasMore: currentRemote.hasMore,
      }),
    [scopedWorkspaces, list, archivedSet, normalizedQuery, currentRemote.items, currentRemote.hasMore, limit],
  );

  const loading = normalizedQuery !== '' && currentRemote.status === 'loading';
  const scopeKey = `${workspaceId ?? ''}\u0000${normalizedQuery}`;
  const auto = useRef<{ key: string; count: number }>({ key: '', count: 0 });

  const showMore = useCallback((): void => {
    if (loading) return;
    setPage((current) => {
      if (current.scope !== scope) return current;
      const fetch = currentRemote.hasMore;
      return {
        scope,
        limit: current.limit + pageSize,
        before: fetch ? currentRemote.items : current.before,
      };
    });
  }, [loading, currentRemote.hasMore, currentRemote.items, scope, pageSize]);

  useEffect(() => {
    if (auto.current.key !== scopeKey) auto.current = { key: scopeKey, count: 0 };
    if (normalizedQuery === '' || workspaceId === undefined) return;
    if (page.scope !== scope) return;
    if (currentRemote.status !== 'ready' || !currentRemote.hasMore) return;
    if (hits.hits.length >= limit) return;
    if (auto.current.count >= SEARCH_AUTO_PAGES) return;
    auto.current.count += 1;
    setPage((current) =>
      current.scope === scope
        ? { scope, limit: current.limit + pageSize, before: currentRemote.items }
        : current,
    );
  }, [
    scopeKey,
    normalizedQuery,
    workspaceId,
    page.scope,
    scope,
    currentRemote.status,
    currentRemote.hasMore,
    currentRemote.items,
    hits.hits.length,
    limit,
    pageSize,
  ]);

  const searching = normalizedQuery !== '';
  const pending = searching && (currentRemote.status === 'loading' || currentRemote.status === 'idle');
  const indexing =
    searching &&
    !currentRemote.complete &&
    (currentRemote.progress?.state ?? 'indexing') === 'indexing';
  const skeleton = loading || indexing || hits.hasMore;
  const more = !loading && hits.hasMore;

  return {
    searching,
    query: normalizedQuery,
    status: currentRemote.status,
    loading,
    pending,
    indexing,
    skeleton,
    more,
    hits,
    showMore,
  };
}
