import type { ApiResponse } from '@dsh-workbench/shared';
import { MARKET_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketSnapshot } from '@/shared/hooks/data/market-queries';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { errorStateOf } from '@/shared/hooks/data/resource-view';
import { createFactBackedStore } from '@/shared/hooks/data/fact-store';
import { createLatestRead } from '@/shared/hooks/data/read-request';
import { sharedMarketSnapshotGuard, type MarketSnapshotGuard } from './market-snapshot-guard';

export function marketSessionStartedAt(guard: MarketSnapshotGuard = sharedMarketSnapshotGuard): number {
  return guard.startedAt();
}

const SNAPSHOT_TIMEOUT_MS = 120_000;
const SNAPSHOT_MAX_ATTEMPTS = 3;
const SNAPSHOT_RETRY_MS = 2_000;

export interface MarketSnapshotClientDeps {
  readonly read: (signal: AbortSignal) => Promise<ApiResponse<MarketSnapshot>>;
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly guard?: MarketSnapshotGuard | undefined;
}

export interface MarketSnapshotClientStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ResourceState<MarketSnapshot>;
  refresh(): Promise<void>;
}

function loadingStateOf(previous: ResourceState<MarketSnapshot>): ResourceState<MarketSnapshot> {
  return {
    phase: 'loading',
    ...(previous.value === undefined ? {} : { value: previous.value }),
    ...(previous.at === undefined ? {} : { at: previous.at }),
    ...(previous.error === undefined ? {} : { error: previous.error, stale: true }),
  };
}

export function createMarketSnapshotClientStore(deps: MarketSnapshotClientDeps): MarketSnapshotClientStore {
  let state: ResourceState<MarketSnapshot> = { phase: 'loading' };
  let queued = false;
  let notify: () => void = () => {};
  const latest = createLatestRead<MarketSnapshot>({ timeoutMs: SNAPSHOT_TIMEOUT_MS });
  const guard = deps.guard ?? sharedMarketSnapshotGuard;

  const apply = (next: ResourceState<MarketSnapshot>): void => {
    state = next;
    notify();
  };

  function accept(value: MarketSnapshot): void {
    const accepted = guard.accept(value);
    apply({ phase: 'ready', value: accepted.snapshot, at: Date.now() });
  }

  async function startRead(): Promise<boolean | void> {
    if (latest.busy) {
      queued = true;
      return;
    }
    queued = false;
    apply(loadingStateOf(state));
    const outcome = await latest.run(deps.read);
    const next = queued;
    queued = false;
    if (outcome.kind === 'ok') {
      accept(outcome.value);
      if (next) void startRead();
      return true;
    }
    if (outcome.kind === 'error') {
      apply(errorStateOf(state, outcome.error));
      if (next) void startRead();
      return false;
    }
    if (!outcome.timedOut) return undefined;
    apply(errorStateOf(state, { code: 'timeout', message: outcome.message }));
    if (next) void startRead();
    return false;
  }

  const { store, notify: publish } = createFactBackedStore({
    subscribeFact: deps.subscribeFact,
    refresh: () => startRead(),
    getSnapshot: () => state,
    retry: { maxAttempts: SNAPSHOT_MAX_ATTEMPTS, retryMs: SNAPSHOT_RETRY_MS },
    onStop: () => {
      latest.cancel();
      queued = false;
    },
  });
  notify = publish;
  return store;
}

export function createMarketSnapshotStore(guard: MarketSnapshotGuard = sharedMarketSnapshotGuard): MarketSnapshotClientStore {
  return createMarketSnapshotClientStore({
    read: fetchMarketSnapshot,
    subscribeFact: (listener) => subscribeFactRevision(MARKET_FACT, listener),
    guard,
  });
}
