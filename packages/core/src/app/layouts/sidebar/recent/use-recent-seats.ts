import { useSyncExternalStore } from 'react';
import { recentSeatsStore } from './recent-seats';

export function useRecentSeats(): readonly string[] {
  return useSyncExternalStore(recentSeatsStore.subscribe, recentSeatsStore.orderSnapshot);
}
