import { useEffect, useSyncExternalStore } from 'react';
import type { SessionStatusSnapshot, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import type { RecentSeatState } from '@/modules/sessions';
import { recentSeatsStore } from './recent-seats';

export function useRecentSeats(
  workspaces: readonly WorkspaceView[],
  list: SessionsSnapshot,
  statusById: SessionStatusSnapshot,
  archivedIds: ReadonlySet<string>,
): RecentSeatState {
  const snapshot = useSyncExternalStore(recentSeatsStore.subscribe, recentSeatsStore.getSnapshot);
  useEffect(() => {
    recentSeatsStore.sync({ workspaces, list, statusById, archivedIds });
  }, [workspaces, list, statusById, archivedIds]);
  return snapshot;
}
