import { sameSeatOrder, sameSeatRows } from '@/modules/sessions';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { readRecentSeats } from '@/shared/hooks/runtime/recent-seats';
import type { RecentSeatRow } from '@dsh-workbench/shared';
import { RECENT_SEATS_ROUTE, type RecentSeatsSnapshot } from '@/kernel/contract/recent-seats';

export interface RecentSeatsClientState {
  readonly order: readonly string[];
  readonly rows: Readonly<Record<string, RecentSeatRow>>;
  readonly epoch: string | null;
  readonly loaded: boolean;
}

export interface RecentSeatsClientDeps {
  readonly read: () => Promise<RecentSeatsSnapshot | undefined>;
  readonly subscribeFact: (listener: () => void) => () => void;
}

export interface RecentSeatsClientStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): RecentSeatsClientState;
  orderSnapshot(): readonly string[];
  refresh(): Promise<void>;
}

const READ_RETRY_MS = 2000;
const EMPTY_STATE: RecentSeatsClientState = { order: [], rows: {}, epoch: null, loaded: false };

export function createRecentSeatsClientStore(deps: RecentSeatsClientDeps): RecentSeatsClientStore {
  let state = EMPTY_STATE;
  let latest = 0;
  let started = false;
  let stopFact: (() => void) | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const clearRetry = (): void => {
    if (retry === null) return;
    clearTimeout(retry);
    retry = null;
  };

  const applySnapshot = (answer: RecentSeatsSnapshot): void => {
    if (
      state.loaded &&
      state.epoch === answer.epoch &&
      sameSeatOrder(state.order, answer.order) &&
      sameSeatRows(state.rows, answer.rows)
    ) return;
    state = { order: answer.order, rows: answer.rows, epoch: answer.epoch, loaded: true };
    for (const listener of listeners) listener();
  };

  const refresh = async (): Promise<void> => {
    const ticket = ++latest;
    const answer = await deps.read();
    if (ticket !== latest) return;
    if (answer === undefined) {
      if (started && retry === null) {
        retry = setTimeout(() => {
          retry = null;
          if (started) void refresh();
        }, READ_RETRY_MS);
      }
      return;
    }
    clearRetry();
    applySnapshot(answer);
  };

  const start = (): void => {
    if (started) return;
    started = true;
    stopFact = deps.subscribeFact(() => {
      void refresh();
    });
    void refresh();
  };

  const stop = (): void => {
    if (!started) return;
    started = false;
    stopFact?.();
    stopFact = null;
    clearRetry();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stop();
      };
    },
    getSnapshot: () => state,
    orderSnapshot: () => state.order,
    refresh,
  };
}

export const recentSeatsStore = createRecentSeatsClientStore({
  read: readRecentSeats,
  subscribeFact: (listener) => subscribeFactRevision(RECENT_SEATS_ROUTE, listener),
});
