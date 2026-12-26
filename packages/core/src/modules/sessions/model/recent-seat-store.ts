import type { RecentSeatRow, RecentSeatsSnapshot } from '@dsh-workbench/shared';
import {
  EMPTY_RECENT_SEATS,
  sameSeatOrder,
  sameSeatRows,
  syncRecentSeats,
  type RecentSeatState,
  type RecentSeatsInput,
} from './recent-seats';

export interface RecentSeatStoreResult {
  readonly snapshot: RecentSeatsSnapshot;
  readonly orderChanged: boolean;
  readonly snapshotChanged: boolean;
}

export interface RecentSeatStore {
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

export function createRecentSeatStore(options: {
  readonly epoch: string;
  readonly initial?: RecentSeatState | undefined;
}): RecentSeatStore {
  const epoch = options.epoch;
  let state = options.initial ?? EMPTY_RECENT_SEATS;
  let snapshot: RecentSeatsSnapshot = { epoch, order: state.order, rows: {} };
  return {
    snapshot: () => snapshot,
    report(input) {
      const next = syncRecentSeats(state, input);
      const orderChanged = !sameSeatOrder(state.order, next.order);
      const rows = rowsOf(next.order, input.rows);
      const rowsChanged = !sameSeatRows(snapshot.rows, rows);
      if (next === state && !rowsChanged) return { snapshot, orderChanged: false, snapshotChanged: false };
      state = next;
      if (orderChanged || rowsChanged) {
        snapshot = { epoch, order: next.order, rows };
        return { snapshot, orderChanged, snapshotChanged: true };
      }
      return { snapshot, orderChanged: false, snapshotChanged: false };
    },
  };
}
