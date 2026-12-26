import type { ApiError, ApiResponse } from '@dsh-workbench/shared';
import { MARKET_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketSnapshot } from '@/shared/hooks/data/market-queries';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { createFactBackedStore } from '@/shared/hooks/data/fact-store';

let sessionStartedAt: number | null = null;
let lastEpoch: string | null = null;
let lastRevision = -1;
let lastAccepted: MarketSnapshot | null = null;

export function marketSessionStartedAt(): number {
  return sessionStartedAt ?? Date.now();
}

const SNAPSHOT_TIMEOUT_MS = 120_000;
const SNAPSHOT_MAX_ATTEMPTS = 3;
const SNAPSHOT_RETRY_MS = 2_000;

export interface MarketSnapshotClientDeps {
  readonly read: (signal: AbortSignal) => Promise<ApiResponse<MarketSnapshot>>;
  readonly subscribeFact: (listener: () => void) => () => void;
}

export interface MarketSnapshotClientStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ResourceState<MarketSnapshot>;
  refresh(): Promise<void>;
}

export function errorStateOf<T>(previous: ResourceState<T>, error: ApiError): ResourceState<T> {
  return {
    phase: 'error',
    error,
    ...(previous.value === undefined ? {} : { value: previous.value, stale: true }),
    ...(previous.at === undefined ? {} : { at: previous.at }),
  };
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
  let running = false;
  let retry: ReturnType<typeof globalThis.setTimeout> | null = null;
  let attempts = 0;
  let controller: AbortController | null = null;
  let timeout: ReturnType<typeof globalThis.setTimeout> | null = null;
  let queued = false;
  let ticket = 0;
  let notify: () => void = () => {};

  const apply = (next: ResourceState<MarketSnapshot>): void => {
    state = next;
    notify();
  };

  const clearRetry = (): void => {
    if (retry === null) return;
    globalThis.clearTimeout(retry);
    retry = null;
  };

  const clearReadTimeout = (): void => {
    if (timeout === null) return;
    globalThis.clearTimeout(timeout);
    timeout = null;
  };

  function scheduleRetry(): void {
    clearRetry();
    retry = globalThis.setTimeout(() => {
      retry = null;
      if (!running) return;
      attempts += 1;
      void startRead();
    }, SNAPSHOT_RETRY_MS);
  }

  function reportReadFailure(error: ApiError, id: number): void {
    if (id !== ticket) return;
    apply(errorStateOf(state, error));
    if (running && attempts + 1 < SNAPSHOT_MAX_ATTEMPTS) scheduleRetry();
  }

  async function startRead(): Promise<void> {
    clearRetry();
    if (controller !== null) {
      queued = true;
      return;
    }
    const id = ++ticket;
    const current = new AbortController();
    controller = current;
    queued = false;
    timeout = globalThis.setTimeout(() => current.abort(), SNAPSHOT_TIMEOUT_MS);
    apply(loadingStateOf(state));

    const finish = (): boolean => {
      if (id !== ticket) return false;
      clearReadTimeout();
      if (controller === current) controller = null;
      const next = queued;
      queued = false;
      return next;
    };

    const read = async (): Promise<void> => {
      let response: ApiResponse<MarketSnapshot>;
      try {
        response = await deps.read(current.signal);
      } catch (error) {
        const next = finish();
        if (id !== ticket) return;
        if (current.signal.aborted) {
          reportReadFailure({ code: 'timeout', message: error instanceof Error ? error.message : String(error) }, id);
        } else {
          reportReadFailure({ code: 'network', message: error instanceof Error ? error.message : String(error) }, id);
        }
        if (next) void startRead();
        return;
      }
      const next = finish();
      if (id !== ticket) return;
      if (response.ok) {
        attempts = 0;
        clearRetry();
        const value = response as unknown as MarketSnapshot;
        if (lastEpoch !== null && value.epoch === lastEpoch && value.revision < lastRevision) {
          const known = lastAccepted;
          if (known !== null) apply({ phase: 'ready', value: known, at: Date.now() });
        } else {
          if (lastEpoch !== value.epoch) {
            lastEpoch = value.epoch;
            lastRevision = value.revision;
          } else {
            lastRevision = Math.max(lastRevision, value.revision);
          }
          lastAccepted = value;
          sessionStartedAt ??= value.serverNow;
          apply({ phase: 'ready', value, at: Date.now() });
        }
      } else {
        reportReadFailure(response.error, id);
      }
      if (next) void startRead();
    };
    await read();
  }

  const { store, notify: publish } = createFactBackedStore({
    subscribeFact: deps.subscribeFact,
    refresh: () => startRead(),
    getSnapshot: () => state,
    onStart: () => {
      running = true;
    },
    onStop: () => {
      running = false;
      clearRetry();
      ticket += 1;
      clearReadTimeout();
      if (controller !== null) {
        controller.abort();
        controller = null;
      }
      queued = false;
    },
  });
  notify = publish;
  return store;
}

export function createMarketSnapshotStore(): MarketSnapshotClientStore {
  return createMarketSnapshotClientStore({
    read: fetchMarketSnapshot,
    subscribeFact: (listener) => subscribeFactRevision(MARKET_FACT, listener),
  });
}
