import { useEffect } from 'react';
import type {
  HostSurface,
  RuntimeCapabilities,
  RuntimeProfile,
  RuntimeStatus,
} from '@dsh-workbench/shared';
import { readRuntimeCapabilities } from '../data/runtime-queries';
import { createRetrySchedule } from '../data/retry-schedule';
import { createLatestTickets } from '../data/latest-ticket';
import { createSharedStore, type SharedStore } from '@/kernel/client/store-kit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { useSharedSelector } from './use-shared-store';

interface RuntimeCapabilitiesState {
  readonly capabilities: RuntimeCapabilities | undefined;
  readonly profile: RuntimeProfile | undefined;
  readonly surface: HostSurface | undefined;
  readonly runtimes: Readonly<Record<string, RuntimeStatus>> | undefined;
}

const EMPTY_STATE: RuntimeCapabilitiesState = {
  capabilities: undefined,
  profile: undefined,
  surface: undefined,
  runtimes: undefined,
};

const HEALTH_RETRY_MS = 2_000;

export interface RuntimeCapabilitiesRuntime {
  readonly store: SharedStore<RuntimeCapabilitiesState>;
  kick(): void;
  dispose(): void;
}

export function createRuntimeCapabilitiesRuntime(): RuntimeCapabilitiesRuntime {
  let started = false;
  let active = false;
  const loads = createLatestTickets();

  const healthRetry = createRetrySchedule([HEALTH_RETRY_MS, HEALTH_RETRY_MS], () => {
    retryAfterBackoff();
  });

  const runtimeStore = createSharedStore<RuntimeCapabilitiesState>({
    initial: EMPTY_STATE,
    start: () => {
      active = true;
      kick();
    },
    stop: () => {
      active = false;
      started = false;
      loads.invalidate();
      healthRetry.reset();
    },
  });

  function retryAfterBackoff(): void {
    if (started || runtimeStore.get().capabilities !== undefined) return;
    load();
  }

  function kick(): void {
    if (started || runtimeStore.get().capabilities !== undefined) return;
    load();
  }

  function retryLater(): void {
    if (!active) return;
    healthRetry.schedule();
  }

  function failed(): void {
    started = false;
    runtimeStore.set(EMPTY_STATE);
    retryLater();
  }

  function publish(
    capabilities: RuntimeCapabilities,
    profile: RuntimeProfile | undefined,
    surface: HostSurface | undefined,
    runtimes: Readonly<Record<string, RuntimeStatus>> | undefined,
  ): void {
    runtimeStore.set({ capabilities, profile, surface, runtimes });
  }

  function load(): void {
    started = true;
    healthRetry.clear();
    const mine = loads.open();
    void readRuntimeCapabilities().then(
      (answer) => {
        if (!mine.current() || !active) return;
        if (!answer.ok) {
          failed();
          return;
        }
        healthRetry.reset();
        publish(
          answer.capabilities,
          answer.runtimeProfile ?? undefined,
          answer.surface ?? undefined,
          answer.runtimes ?? undefined,
        );
      },
      () => {
        if (!mine.current() || !active) return;
        failed();
      },
    );
  }

  return {
    store: runtimeStore,
    kick,
    dispose: () => {
      healthRetry.reset();
      started = false;
      active = false;
      loads.invalidate();
      runtimeStore.reset();
    },
  };
}

const slot = createRuntimeSlot(createRuntimeCapabilitiesRuntime());

export function installRuntimeCapabilitiesRuntime(runtime: RuntimeCapabilitiesRuntime): void {
  slot.install(runtime);
}

export function pluginMarketOf(capabilities: RuntimeCapabilities | undefined): boolean {
  return capabilities?.pluginMarket !== false;
}

export const runtimeCapabilitiesValue = (): RuntimeCapabilities | undefined => currentState().capabilities;

export const runtimeProfileValue = (): RuntimeProfile | undefined => currentState().profile;

export const hostSurfaceValue = (): HostSurface | undefined => currentState().surface;

export const runtimeStatusesValue = (): Readonly<Record<string, RuntimeStatus>> | undefined =>
  currentState().runtimes;

function currentState(): RuntimeCapabilitiesState {
  return slot.current().store.get();
}

function useRuntimeView<T>(pick: (state: RuntimeCapabilitiesState) => T): T {
  const runtime = slot.current();
  useEffect(() => {
    runtime.kick();
  }, [runtime]);
  return useSharedSelector(runtime.store, pick);
}

export const useRuntimeCapabilities = (): RuntimeCapabilities | undefined =>
  useRuntimeView((state) => state.capabilities);

export const useHostSurface = (): HostSurface | undefined => useRuntimeView((state) => state.surface);

export const useRuntimeStatuses = (): Readonly<Record<string, RuntimeStatus>> | undefined =>
  useRuntimeView((state) => state.runtimes);
