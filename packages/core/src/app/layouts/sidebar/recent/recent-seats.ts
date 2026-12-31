import type { ApiResponse, RecentSeatRow } from '@dsh-workbench/shared';
import { sameSeatOrder, sameSeatRows } from '@/modules/sessions';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { createResourceStore } from '@/shared/hooks/data/resource-store';
import type { ResourceState } from '@/shared/hooks/data/resource-view';
import { readRecentSeats } from '@/shared/hooks/runtime/recent-seats';
import { RECENT_SEATS_ROUTE, type RecentSeatsSnapshot } from '@dsh-workbench/shared/contract/protocol/recent-seats';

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
  const resource = createResourceStore<RecentSeatsSnapshot>({
    read: async (): Promise<ApiResponse<RecentSeatsSnapshot> | undefined> => {
      const answer = await deps.read();
      return answer === undefined ? undefined : { ok: true, ...answer };
    },
    subscribeFact: deps.subscribeFact,
    retry: { retryMs: READ_RETRY_MS },
    loading: false,
    queue: false,
    sameValue: (previous, next) =>
      previous.epoch === next.epoch &&
      sameSeatOrder(previous.order, next.order) &&
      sameSeatRows(previous.rows, next.rows),
  });
  let lastResource: ResourceState<RecentSeatsSnapshot> | undefined;
  let lastClient: RecentSeatsClientState = EMPTY_STATE;

  const clientSnapshot = (): RecentSeatsClientState => {
    const current = resource.getSnapshot();
    if (current === lastResource) return lastClient;
    lastResource = current;
    const value = current.value;
    lastClient = value === undefined
      ? EMPTY_STATE
      : { order: value.order, rows: value.rows, epoch: value.epoch, loaded: true };
    return lastClient;
  };

  return {
    subscribe: resource.subscribe,
    getSnapshot: clientSnapshot,
    orderSnapshot: () => clientSnapshot().order,
    refresh: () => resource.refresh(),
  };
}

export const recentSeatsStore = createRecentSeatsClientStore({
  read: readRecentSeats,
  subscribeFact: (listener) => subscribeFactRevision(RECENT_SEATS_ROUTE, listener),
});
