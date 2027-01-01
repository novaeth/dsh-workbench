import type { ApiResponse, Query } from '@dsh-workbench/shared';
import { apiGet } from '@dsh-workbench/shared';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

interface Flight {
  readonly task: Promise<ApiResponse<unknown>>;
  readonly controller: AbortController;
  waiters: number;
}

export interface ApiResourceRuntime {
  request<T>(
    route: string,
    query: Query,
    key: string,
  ): { task: Promise<ApiResponse<T>>; release: () => void };
  dispose(): void;
}

export function createApiResourceRuntime(): ApiResourceRuntime {
  const inflight = new Map<string, Flight>();

  function release(key: string, entry: Flight): void {
    if (inflight.get(key) !== entry) return;
    entry.waiters -= 1;
    if (entry.waiters > 0) return;
    inflight.delete(key);
    entry.controller.abort();
  }

  return {
    request: <T>(route: string, query: Query, key: string) => {
      const pending = inflight.get(key);
      if (pending !== undefined) {
        pending.waiters += 1;
        return { task: pending.task as Promise<ApiResponse<T>>, release: () => release(key, pending) };
      }

      const controller = new AbortController();
      const entry = {
        task: apiGet<T>(route, query, { signal: controller.signal }).finally(() => {
          if (inflight.get(key) === entry) inflight.delete(key);
        }) as Promise<ApiResponse<unknown>>,
        controller,
        waiters: 1,
      };
      inflight.set(key, entry);
      return { task: entry.task as Promise<ApiResponse<T>>, release: () => release(key, entry) };
    },
    dispose: () => {
      for (const entry of inflight.values()) entry.controller.abort();
      inflight.clear();
    },
  };
}

const slot = createRuntimeSlot(createApiResourceRuntime());

export function installApiResourceRuntime(runtime: ApiResourceRuntime): void {
  slot.install(runtime);
}

export function requestRuntimeResource<T>(
  route: string,
  query: Query,
  key: string,
): { task: Promise<ApiResponse<T>>; release: () => void } {
  return slot.current().request<T>(route, query, key);
}
