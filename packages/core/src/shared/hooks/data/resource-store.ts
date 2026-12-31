import type { ApiResponse } from '@dsh-workbench/shared';
import { createFactBackedStore, type FactBackedStore, type FactBackedStoreRetry } from './fact-store';
import { createLatestRead } from './read-request';
import { errorStateOf, type ResourceState } from './resource-view';

export interface ResourceStoreOptions<T> {
  readonly read: (signal: AbortSignal) => Promise<ApiResponse<T> | undefined>;
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly timeoutMs?: number | undefined;
  readonly retry?: FactBackedStoreRetry | undefined;
  readonly loading?: boolean | undefined;
  readonly queue?: boolean | undefined;
  readonly accept?: ((value: T) => T) | undefined;
  readonly sameValue?: ((previous: T, next: T) => boolean) | undefined;
  readonly initialState?: ResourceState<T> | undefined;
}

function loadingStateOf<T>(previous: ResourceState<T>): ResourceState<T> {
  return {
    phase: 'loading',
    ...(previous.value === undefined ? {} : { value: previous.value }),
    ...(previous.at === undefined ? {} : { at: previous.at }),
    ...(previous.error === undefined ? {} : { error: previous.error, stale: true }),
  };
}

export function createResourceStore<T>(options: ResourceStoreOptions<T>): FactBackedStore<ResourceState<T>> {
  let state: ResourceState<T> = options.initialState ?? { phase: 'loading' };
  let queued = false;
  let notify: () => void = () => {};
  const latest = createLatestRead<T>({ timeoutMs: options.timeoutMs });
  const queuedReads = options.queue ?? true;
  const loading = options.loading ?? true;

  const apply = (next: ResourceState<T>): void => {
    state = next;
    notify();
  };

  const accept = (value: T): void => {
    const accepted = options.accept === undefined ? value : options.accept(value);
    if (options.sameValue !== undefined && state.value !== undefined && options.sameValue(state.value, accepted)) return;
    apply({ phase: 'ready', value: accepted, at: Date.now() });
  };

  const startRead = async (): Promise<boolean | void> => {
    if (queuedReads && latest.busy) {
      queued = true;
      return;
    }
    queued = false;
    if (loading) apply(loadingStateOf(state));
    const outcome = await latest.run(options.read);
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
    if (outcome.kind === 'empty') {
      if (next) void startRead();
      return false;
    }
    if (!outcome.timedOut) return undefined;
    apply(errorStateOf(state, { code: 'timeout', message: outcome.message }));
    if (next) void startRead();
    return false;
  };

  const { store, notify: publish } = createFactBackedStore({
    subscribeFact: options.subscribeFact,
    refresh: () => startRead(),
    getSnapshot: () => state,
    retry: options.retry,
    onStop: () => {
      latest.cancel();
      queued = false;
    },
  });
  notify = publish;
  return store;
}
