import { useEffect } from 'react';
import type {
  HostSurface,
  RuntimeCapabilities,
  RuntimeProfile,
  RuntimeStatus,
} from '@dsh-workbench/shared';
import { readRuntimeCapabilities } from '../data/runtime-queries';
import { createRetrySchedule } from '../data/retry-schedule';
import { createSharedStore } from '@/kernel/client/store-kit';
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

let started = false;
let active = false;
let epoch = 0;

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
    epoch += 1;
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
  const mine = (epoch += 1);
  void readRuntimeCapabilities().then(
    (answer) => {
      if (mine !== epoch || !active) return;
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
      if (mine !== epoch || !active) return;
      failed();
    },
  );
}

export function pluginMarketOf(capabilities: RuntimeCapabilities | undefined): boolean {
  return capabilities?.pluginMarket !== false;
}

export function runtimeCapabilitiesValue(): RuntimeCapabilities | undefined {
  return runtimeStore.get().capabilities;
}

export function runtimeProfileValue(): RuntimeProfile | undefined {
  return runtimeStore.get().profile;
}

export function hostSurfaceValue(): HostSurface | undefined {
  return runtimeStore.get().surface;
}

export function runtimeStatusesValue(): Readonly<Record<string, RuntimeStatus>> | undefined {
  return runtimeStore.get().runtimes;
}

export function resetRuntimeCapabilities(): void {
  healthRetry.reset();
  started = false;
  active = false;
  epoch += 1;
  runtimeStore.reset();
}

function useRuntimeView<T>(pick: (state: RuntimeCapabilitiesState) => T): T {
  useEffect(() => {
    kick();
  }, []);
  return useSharedSelector(runtimeStore, pick);
}

export function useRuntimeCapabilities(): RuntimeCapabilities | undefined {
  return useRuntimeView((state) => state.capabilities);
}

export function useHostSurface(): HostSurface | undefined {
  return useRuntimeView((state) => state.surface);
}

export function useRuntimeStatuses(): Readonly<Record<string, RuntimeStatus>> | undefined {
  return useRuntimeView((state) => state.runtimes);
}
