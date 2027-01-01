import { createHash } from 'node:crypto';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { type ProbePort } from '@dsh-workbench/shared/host-internal/adapters';
import { PROBE_TTL_MS } from '@dsh-workbench/shared/host-internal/runtime';
import { type UnitCapability } from '@dsh-workbench/shared/host-internal/unit';
import { hostOsOf } from '@dsh-workbench/shared/host-internal/platform';
import { now as clockNow } from '@dsh-workbench/shared/host-internal/runtime';
import { createTimedMemo } from './probe-cache.js';
import { loadCapabilities } from './probe-units.js';
import type { ProbeContext } from './probe-context.js';
import { createProbeInstanceState, type ProbeInstanceState } from './probe-instance.js';

export type DependencyProbeCallOptions = Parameters<ProbePort['probeUnits']>[0] & {
  readonly platform?: HostOs | undefined;
  readonly managedBinDirs?: readonly string[] | undefined;
  readonly binRoot?: string | undefined;
  readonly fetchLatest?: typeof fetch | undefined;
  readonly context?: ProbeContext | undefined;
};

export interface DependencyProbeFactoryOptions {
  readonly now?: (() => number) | undefined;
  readonly platform?: HostOs | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly managedBinDirs?: readonly string[] | undefined;
  readonly binRoot?: string | undefined;
  readonly fetchLatest?: typeof fetch | undefined;
  readonly context?: ProbeContext | undefined;
  readonly instance?: ProbeInstanceState | undefined;
}

export interface DependencyProbe {
  probeUnits(options: DependencyProbeCallOptions): Promise<UnitCapability[]>;
}

function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized);
  if (typeof value !== 'object' || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const item = (value as Record<string, unknown>)[key];
    if (item !== undefined) out[key] = normalized(item);
  }
  return out;
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(normalized(value)) ?? 'null').digest('hex');
}

function cacheable(capability: UnitCapability): boolean {
  return capability.status !== 'unchecked' &&
    !capability.needs.some((need) => need.kind === 'bin' && need.status === 'unchecked');
}

export function createDependencyProbe(options: DependencyProbeFactoryOptions = {}): DependencyProbe {
  const now = options.now ?? clockNow;
  const instance = options.instance ?? createProbeInstanceState();
  const unitCache = createTimedMemo<UnitCapability>(PROBE_TTL_MS);
  const pendingProbes = new Map<string, Promise<UnitCapability[]>>();
  const latestCacheWrite = new Map<string, number>();
  let requestSequence = 0;

  return {
    async probeUnits(call) {
      const { seam, runtimeCommands, units, force = false } = call;
      const context: ProbeContext =
        call.context ??
        options.context ?? {
          env: options.env ?? process.env,
          platform: call.platform ?? options.platform ?? hostOsOf(),
        };
      const { env, platform } = context;
      const managedBinDirs = call.managedBinDirs ?? options.managedBinDirs;
      const binRoot = call.binRoot ?? options.binRoot;
      const fetchLatest = call.fetchLatest ?? options.fetchLatest;
      const scope = fingerprint({
        platform,
        runtimeCommands,
        units: [...units].sort((left, right) => left.unit.localeCompare(right.unit)),
        managedBinDirs: managedBinDirs ?? null,
        binRoot: binRoot ?? null,
        env,
      });
      const keyOf = (unit: string): string => `${scope}:${unit}`;

      if (!force) {
        const at = now();
        const hits = units.map((unit) => unitCache.get(keyOf(unit.unit), at));
        if (hits.every((hit) => hit !== undefined)) return hits as UnitCapability[];
        const shared = pendingProbes.get(fingerprint({ scope, units }));
        if (shared !== undefined) return shared;
      }

      const requestId = ++requestSequence;
      const task = (async (): Promise<UnitCapability[]> => {
        const capabilities = await loadCapabilities({
          seam,
          runtimeCommands,
          units,
          force,
          platform,
          env,
          instance,
          managedBinDirs,
          binRoot,
          fetchLatest,
        });
        const at = now();
        for (const capability of capabilities) {
          const key = keyOf(capability.unit);
          if (!cacheable(capability) || (latestCacheWrite.get(key) ?? 0) >= requestId) continue;
          unitCache.set(key, capability, at);
          latestCacheWrite.set(key, requestId);
        }
        return capabilities;
      })();
      const key = fingerprint({ scope, units });
      pendingProbes.set(key, task);
      try {
        return await task;
      } finally {
        if (pendingProbes.get(key) === task) pendingProbes.delete(key);
      }
    },
  };
}
