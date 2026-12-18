import { useEffect, useState } from 'react';
import type {
  HostSurface,
  RuntimeCapabilities,
  RuntimeProfile,
  RuntimeStatus,
} from '@dsh-workbench/shared';
import { readRuntimeCapabilities } from '../data/runtime-queries';

let value: RuntimeCapabilities | undefined;
let profile: RuntimeProfile | undefined;
let surface: HostSurface | undefined;
let runtimes: Readonly<Record<string, RuntimeStatus>> | undefined;
let started = false;

const HEALTH_MAX_ATTEMPTS = 3;
const HEALTH_RETRY_MS = 2_000;

let attempts = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

const listeners = new Set<() => void>();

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
  for (const listener of listeners) listener();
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

function clearRetry(): void {
  if (retryTimer !== undefined) clearTimeout(retryTimer);
  retryTimer = undefined;
}

export function resetRuntimeCapabilities(): void {
  clearRetry();
  attempts = 0;
  value = undefined;
  profile = undefined;
  surface = undefined;
  runtimes = undefined;
  started = false;
  listeners.clear();
}

function retryLater(): void {
  if (retryTimer !== undefined) return;
  if (attempts >= HEALTH_MAX_ATTEMPTS) return;
  if (listeners.size === 0) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    if (started || value !== undefined) return;
    load();
  }, HEALTH_RETRY_MS);
}

function failed(): void {
  started = false;
  publish(undefined);
  retryLater();
}

function load(): void {
  started = true;
  attempts += 1;
  void readRuntimeCapabilities().then(
    (answer) => {
      if (!answer.ok) {
        failed();
        return;
      }
      attempts = 0;
      clearRetry();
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
    listeners.add(listener);
    if (value === undefined && !started) load();
    return () => {
      alive = false;
      listeners.delete(listener);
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
