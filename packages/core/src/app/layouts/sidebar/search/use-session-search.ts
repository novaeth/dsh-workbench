import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import type { SessionSearch } from '@/modules/sessions';
import {
  createSessionSearchSession,
  type SessionSearchTimers,
  type SessionSearchView,
} from './session-search-session';

export type { SessionSearchView } from './session-search-session';

export interface SessionSearchInput {
  readonly workspaceId: string | undefined;
  readonly query: string;
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedSet: ReadonlySet<string>;
  readonly searchSessions: SessionSearch;
}

const timers: SessionSearchTimers = {
  setTimeout(callback, delayMs) {
    return globalThis.setTimeout(callback, delayMs);
  },
  clearTimeout(handle) {
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export function useSessionSearch(input: SessionSearchInput): SessionSearchView {
  const { workspaceId, query, workspaces, list, archivedSet, searchSessions } = input;
  const session = useMemo(
    () => createSessionSearchSession({ searchSessions, timers }),
    [searchSessions],
  );
  useEffect(() => () => session.dispose(), [session]);
  useEffect(() => {
    session.setContext({ workspaces, list, archivedSet });
  }, [session, workspaces, list, archivedSet]);
  useEffect(() => {
    session.setScope({ workspaceId, query });
  }, [session, workspaceId, query]);
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const showMore = useMemo(() => () => session.loadMore(), [session]);
  return useMemo(() => ({ ...snapshot, showMore }), [snapshot, showMore]);
}
