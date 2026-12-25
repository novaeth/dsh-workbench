import type { RecentSeatsSnapshot } from '@dsh-workbench/shared';
import {
  EMPTY_RECENT_SEATS,
  sameSeatOrder,
  syncRecentSeats,
  type RecentSeatState,
  type RecentSeatsInput,
} from './recent-seats';

export interface RecentSeatStoreResult {
  readonly snapshot: RecentSeatsSnapshot;
  readonly orderChanged: boolean;
}

export interface RecentSeatStore {
  snapshot(): RecentSeatsSnapshot;
  report(input: RecentSeatsInput): RecentSeatStoreResult;
}

export function createRecentSeatStore(options: {
  readonly epoch: string;
  readonly initial?: RecentSeatState | undefined;
}): RecentSeatStore {
  const epoch = options.epoch;
  let state = options.initial ?? EMPTY_RECENT_SEATS;
  let snapshot: RecentSeatsSnapshot = { epoch, order: state.order };
  return {
    snapshot: () => snapshot,
    report(input) {
      const next = syncRecentSeats(state, input);
      if (next === state) return { snapshot, orderChanged: false };
      const orderChanged = !sameSeatOrder(state.order, next.order);
      state = next;
      if (orderChanged) snapshot = { epoch, order: next.order };
      return { snapshot, orderChanged };
    },
  };
}
