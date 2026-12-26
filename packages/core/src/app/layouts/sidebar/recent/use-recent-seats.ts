import { useSyncExternalStore } from 'react';
import { recentSeatsStore, type RecentSeatsClientState } from './recent-seats';

export function useRecentSeats(): RecentSeatsClientState {
  return useSyncExternalStore(recentSeatsStore.subscribe, recentSeatsStore.getSnapshot);
}
