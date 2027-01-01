import { useSyncExternalStore } from 'react';
import { recentSeatsRuntime, type RecentSeatsClientState } from './recent-seats';

export function useRecentSeats(): RecentSeatsClientState {
  const store = recentSeatsRuntime().store;
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
