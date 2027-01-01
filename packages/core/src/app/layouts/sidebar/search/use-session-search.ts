import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import type { SessionSearch } from '@/modules/sessions';
import { browserTimers } from '@/kernel/client/store-kit';
import {
  createSessionSearchSession,
  type SessionSearchView,
} from './session-search-session';

export type { SessionSearchView } from './session-search-session';

export interface SessionSearchInput {
  readonly workspaceId: string | undefined;
  readonly query: string;
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedSet: ReadonlySet<string>;
  readonly engaged: ReadonlySet<string>;
  readonly searchSessions: SessionSearch;
}

export function useSessionSearch(input: SessionSearchInput): SessionSearchView {
  const { workspaceId, query, workspaces, list, archivedSet, engaged, searchSessions } = input;
  const session = useMemo(
    () => createSessionSearchSession({ searchSessions, timers: browserTimers }),
    [searchSessions],
  );
  useEffect(() => () => session.dispose(), [session]);
  useEffect(() => {
    session.setContext({ workspaces, list, archivedSet, engaged });
  }, [session, workspaces, list, archivedSet, engaged]);
  useEffect(() => {
    session.setScope({ workspaceId, query });
  }, [session, workspaceId, query]);
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const showMore = useMemo(() => () => session.loadMore(), [session]);
  return useMemo(() => ({ ...snapshot, showMore }), [snapshot, showMore]);
}
