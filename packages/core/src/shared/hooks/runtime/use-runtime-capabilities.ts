import { useEffect, useState } from 'react';
import type {
  HostSurface,
  RuntimeCapabilities,
  RuntimeProfile,
  RuntimeStatus,
} from '@dsh-workbench/shared';
import { readRuntimeCapabilities } from '../data/runtime-queries';
import { createRetrySchedule } from '../data/retry-schedule';
import { createListeners } from '@/kernel/client/store-kit';

let value: RuntimeCapabilities | undefined;
let profile: RuntimeProfile | undefined;
let surface: HostSurface | undefined;
let runtimes: Readonly<Record<string, RuntimeStatus>> | undefined;
let started = false;

const HEALTH_RETRY_MS = 2_000;

const listeners = createListeners();
let watchers = 0;

function subscribe(listener: () => void): () => void {
  watchers += 1;
  const stopListening = listeners.subscribe(listener);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    stopListening();
    watchers -= 1;
  };
}

const healthRetry = createRetrySchedule([HEALTH_RETRY_MS, HEALTH_RETRY_MS], () => {
  if (started || value !== undefined) return;
  load();
});

function publish(
  next: RuntimeCapabilities | undefined,
  nextProfile?: RuntimeProfile | undefined,
  nextSurface?: HostSurface | undefined,
  nextRuntimes?: Readonly<Record<string, RuntimeStatus>> | undefined,
): void {
  value = next;
  profile = nextProfile;
  surface = nextSurface;
  runtimes = nextRuntimes;
  listeners.notify();
}

export function pluginMarketOf(capabilities: RuntimeCapabilities | undefined): boolean {
  return capabilities?.pluginMarket !== false;
}

export function runtimeCapabilitiesValue(): RuntimeCapabilities | undefined {
  return value;
}

export function runtimeProfileValue(): RuntimeProfile | undefined {
  return profile;
}

export function hostSurfaceValue(): HostSurface | undefined {
  return surface;
}

export function runtimeStatusesValue(): Readonly<Record<string, RuntimeStatus>> | undefined {
  return runtimes;
}

export function resetRuntimeCapabilities(): void {
  healthRetry.reset();
  value = undefined;
  profile = undefined;
  surface = undefined;
  runtimes = undefined;
  started = false;
  listeners.clear();
  watchers = 0;
}

function retryLater(): void {
  if (watchers === 0) return;
  healthRetry.schedule();
}

function failed(): void {
  started = false;
  publish(undefined);
  retryLater();
}

function load(): void {
  started = true;
  healthRetry.clear();
  void readRuntimeCapabilities().then(
    (answer) => {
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
    () => failed(),
  );
}

function useRuntimeValue<T>(read: () => T): T {
  const [current, setCurrent] = useState<T>(read);

  useEffect(() => {
    let alive = true;
    const listener = (): void => {
      if (alive) setCurrent(read());
    };
    const stopListening = subscribe(listener);
    if (value === undefined && !started) load();
    return () => {
      alive = false;
      stopListening();
    };
  }, [read]);

  return current;
}

export function useRuntimeCapabilities(): RuntimeCapabilities | undefined {
  return useRuntimeValue(runtimeCapabilitiesValue);
}

export function useHostSurface(): HostSurface | undefined {
  return useRuntimeValue(hostSurfaceValue);
}

export function useRuntimeStatuses(): Readonly<Record<string, RuntimeStatus>> | undefined {
  return useRuntimeValue(runtimeStatusesValue);
}
