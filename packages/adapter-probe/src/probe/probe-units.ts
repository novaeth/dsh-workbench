import { libsBinDirOf, opencliCatalogOf, opencliRuntimePathsOf } from '@dsh-workbench/adapter-runtime';
import { readPluginSites } from '@dsh-workbench/adapter-supply';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { commandNamesMatch } from './command-name.js';
import { join } from 'node:path';
import { managedBinDirsOf, pathInManagedBins } from '../toolchain/managed-bins.js';
import { prependPath, runtimeSeedPaths } from '../toolchain/runtime-seed.js';
import {
  binScopeOf,
  NEED_KIND_SPECS,
  needIdOf,
  mapWithLimit,
} from '@dsh-workbench/shared/host-internal/base';
import { workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import { toolLookupOf } from '@dsh-workbench/shared/host-internal/platform';
import { readJsonObject } from '@dsh-workbench/shared/host-internal/runtime';
import { noWrite } from '@dsh-workbench/shared/host-internal/seam';
import {
  buildSupplyIndex,
  npmSourceOf,
  releaseRecordOf,
  releaseRecordPathOf,
  npmRegistryOf,
} from '@dsh-workbench/shared/host-internal/supply';
import type {
  ExtensionNeed,
  LibNeed,
  BinNeed,
  NeedProbeInput,
  NeedState,
  PluginRelease,
  UnitCapability,
} from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { SupplyIndex } from '@dsh-workbench/shared/host-internal/supply';
import { libStateKeyOf, probeLibs } from './probe-libs.js';
import { aggregate, binStateOf, envStateOf, extensionStateOf } from './probe-verdict.js';
import { nodePlatformOf, type ProbeContext } from './probe-context.js';
import { createProbeInstanceState, type ProbeInstanceState } from './probe-instance.js';

export type { NeedProbeInput, NeedState, UnitCapability } from '@dsh-workbench/shared/host-internal/base';
const BINARY_PROBE_TIMEOUT_MS = 5_000;
const PROBE_CONCURRENCY = 4;
const KNOWN_RUNTIMES: readonly string[] = ['opencli'];

interface RuntimeProbe {
  readonly list?: readonly unknown[] | undefined;
  readonly failure?: string | undefined;
}

interface BinProbe {
  readonly found: boolean;
  readonly managed: boolean;
  readonly failure?: string | undefined;
}

interface BinaryProbe {
  readonly found: boolean;
  readonly path: string | undefined;
  readonly failure?: string | undefined;
}

async function probeBinary(
  seam: Seam,
  name: string,
  platform: HostOs,
  env: Readonly<Record<string, string | undefined>>,
): Promise<BinaryProbe> {
  const lookup = toolLookupOf(name, platform);
  const result = await seam
    .run({
      command: lookup.line,
      intent: noWrite(),
      retry: 'safe',
      timeoutMs: BINARY_PROBE_TIMEOUT_MS,
      bestEffort: true,
      env,
    })
    .catch(() => undefined);
  if (result === undefined) return { found: false, path: undefined, failure: '探测命令没有启动' };
  if (result.timedOut || result.stalled || result.aborted) {
    return { found: false, path: undefined, failure: '探测超时' };
  }
  if (result.denial !== undefined || result.sandbox?.denied === true) {
    return { found: false, path: undefined, failure: '探测被拦截' };
  }
  if (result.exitCode === null) return { found: false, path: undefined, failure: '探测没有正常退出' };
  if (result.exitCode !== 0) {
    const stderr = (result.stderr ?? '').trim();
    if (stderr !== '' && !/could not find files|not found|no .* found/i.test(stderr)) {
      return { found: false, path: undefined, failure: `探测命令失败：${stderr.split(/\r?\n/)[0] ?? stderr}` };
    }
    return { found: false, path: undefined };
  }
  const resolved = (result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== '');
  return { found: true, path: resolved };
}

function conflictOf(index: SupplyIndex, need: ExtensionNeed | LibNeed): string | undefined {
  const entry = index.entryOf(need.kind, need.name);
  if (entry?.conflicted !== true) return undefined;
  const conflict = index.conflicts.find(
    (item) => item.names.includes(need.name) && item.key === entry.key,
  );
  return conflict?.detail ?? '来源声明有冲突';
}

async function releasesOf(
  index: SupplyIndex,
  options: {
    seam: Seam;
    force: boolean;
    env: Readonly<Record<string, string | undefined>>;
    instance: ProbeInstanceState;
  },
): Promise<ReadonlyMap<string, PluginRelease>> {
  const entries = [...index.entries.values()].filter(
    (entry) => entry.kind === 'extension' && !entry.conflicted,
  );
  const signals = await mapWithLimit(entries, PROBE_CONCURRENCY, async (entry) => {
    const source = npmSourceOf(entry.sources);
    if (source === undefined) return undefined;
    const registry = npmRegistryOf(source, options.env);
    return options.instance.release.probeRelease({
      seam: options.seam,
      package: entry.package,
      ...(registry.ok ? { registry: registry.value } : {}),
      force: options.force,
    });
  });
  const found = new Map<string, PluginRelease>();
  entries.forEach((entry, at) => {
    const signal = signals[at];
    if (signal === undefined) return;
    for (const name of entry.names) found.set(`${entry.runtime ?? 'opencli'}:${name}`, signal);
  });
  return found;
}

function runtimeCommandOf(
  need: ExtensionNeed,
  runtimeCommands: Readonly<Record<string, string>>,
): string | undefined {
  const resolved = runtimeCommands[need.runtime];
  if (resolved !== undefined && resolved.trim() !== '') return resolved;
  return KNOWN_RUNTIMES.includes(need.runtime) ? need.runtime : undefined;
}

export interface CapabilityProbeOptions {
  readonly seam: Seam;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly units: readonly NeedProbeInput[];
  readonly force: boolean;
  readonly platform: HostOs;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly instance?: ProbeInstanceState | undefined;
  readonly managedBinDirs?: readonly string[] | undefined;
  readonly binRoot?: string | undefined;
  readonly fetchLatest?: typeof fetch | undefined;
}

export async function loadCapabilities(options: CapabilityProbeOptions): Promise<UnitCapability[]> {
  const { seam, runtimeCommands, units, force, platform, env } = options;
  const instance = options.instance ?? createProbeInstanceState();
  const context: ProbeContext = { env, platform };
  const index = buildSupplyIndex(units.map((unit) => ({ id: unit.unit, needs: unit.needs })), {
    env,
    packagePrefix: 'opencli-plugin-',
  });

  const binNames = [
    ...new Set(
      units.flatMap((unit) =>
        unit.needs.filter((need) => need.kind === 'bin').map((need) => need.name.trim()).filter((name) => name !== ''),
      ),
    ),
  ];
  const extensionNeeds = units.flatMap((unit) =>
    unit.needs.filter((need): need is ExtensionNeed => need.kind === 'extension'),
  );
  const runtimes = [...new Set(extensionNeeds.map((need) => need.runtime))];
  const libNeeds = units.flatMap((unit) =>
    unit.needs.filter((need): need is LibNeed => need.kind === 'lib'),
  );

  const root = workbenchRootOf(undefined, env);
  const probeEnv: NodeJS.ProcessEnv = { ...env };
  const seedPaths = runtimeSeedPaths(root, nodePlatformOf(platform));
  const libsBin = libsBinDirOf(root);
  for (const dir of [seedPaths.opencliBinDir, libsBin, seedPaths.entryDir]) prependPath(dir, probeEnv);
  const managedDirs = options.managedBinDirs ?? managedBinDirsOf(root, nodePlatformOf(platform));
  const binRoot = options.binRoot ?? join(root, 'bin');
  const recordOf = (name: string): string | undefined => {
    const raw = readJsonObject(releaseRecordPathOf(binRoot, name));
    return releaseRecordOf(raw)?.version;
  };
  const binaries = new Map<string, BinProbe>();
  const lists = new Map<string, RuntimeProbe>();
  const runtimeNames = Object.values(runtimeCommands);
  const binProbes = Promise.all(
    binNames.map(async (name) => {
      const known = runtimeNames.some((command) => commandNamesMatch(name, command));
      const probe: BinaryProbe = known
        ? { found: true, path: undefined }
        : await probeBinary(seam, name, platform, probeEnv);
      const managed =
        known ||
        (probe.path !== undefined &&
          pathInManagedBins(probe.path, managedDirs, nodePlatformOf(platform)));
      binaries.set(name, { found: probe.found, managed, ...(probe.failure === undefined ? {} : { failure: probe.failure }) });
    }),
  );
  const runtimeProbes = Promise.all(
    runtimes.map(async (runtime) => {
      const command = runtimeCommands[runtime] ?? (KNOWN_RUNTIMES.includes(runtime) ? runtime : undefined);
      if (command === undefined) {
        lists.set(runtime, { failure: `工作台还不认识运行时 ${runtime}（没有对应的探法）` });
        return;
      }
      const needsPlugins = extensionNeeds.some(
        (need) => need.runtime === runtime && conflictOf(index, need) === undefined,
      );
      if (!needsPlugins) {
        lists.set(runtime, {});
        return;
      }
      const listed = await readPluginSites({ seam, command, platform });
      lists.set(runtime, listed.ok ? { list: listed.sites } : { failure: listed.failure });
    }),
  );
  const libProbes = probeLibs({ needs: libNeeds, seam, force, index, context, instance });
  const releaseBinNeeds = units.flatMap((unit) =>
    unit.needs.filter(
      (need): need is BinNeed => need.kind === 'bin' && need.install?.kind === 'release',
    ),
  );
  const latestProbes = instance.releaseBins.releaseLatestOf({
    needs: releaseBinNeeds,
    force,
    env: { ...env },
    ...(options.fetchLatest === undefined ? {} : { fetchImpl: options.fetchLatest }),
  });
  const releaseProbes = releasesOf(index, { seam, force, env, instance });
  const [, , libStates, releases, latestByRepo] = await Promise.all([
    binProbes,
    runtimeProbes,
    libProbes,
    releaseProbes,
    latestProbes,
  ]);
  const builtin = opencliCatalogOf(
    opencliRuntimePathsOf({ root: join(root, 'opencli'), env: { ...env } }).catalogPath,
  ).commands;

  const statesOfUnit = (unit: NeedProbeInput): NeedState[] =>
    unit.needs.map((need): NeedState => {
      const conflict = need.kind === 'extension' || need.kind === 'lib' ? conflictOf(index, need) : undefined;
      if (conflict !== undefined) {
        return {
          id: needIdOf(need),
          kind: need.kind,
          name: need.name,
          status: 'unchecked',
          detail: `来源冲突：${conflict}`,
        };
      }
      const probeClass = NEED_KIND_SPECS[need.kind].probe;
      if (probeClass === 'bin' && need.kind === 'bin') {
        const probe = binaries.get(need.name);
        const present =
          probe === undefined ? false : binScopeOf(need) === 'machine' ? probe.found : probe.managed;
        const repo = need.install?.kind === 'release' ? need.install.repo.trim() : '';
        return binStateOf(need, present, recordOf(need.name), latestByRepo.get(repo), probe?.failure, context);
      }
      if (probeClass === 'env' && need.kind === 'env') return envStateOf(need, env[need.name]);
      if (probeClass === 'package' && need.kind === 'lib') {
        return (
          libStates.get(libStateKeyOf(need)) ?? libStates.get(need.name) ?? {
            id: needIdOf(need),
            kind: 'lib',
            name: need.name,
            status: 'unchecked',
            detail: '这个共用依赖没进本次探测',
          }
        );
      }
      if (need.kind !== 'extension') {
        return {
          id: needIdOf(need),
          kind: need.kind,
          name: need.name,
          status: 'unchecked',
          detail: '这个种类没有对应的探法 —— 升级工作台',
        };
      }
      const probe = lists.get(need.runtime) ?? { failure: '没跑本次探测' };
      const command = runtimeCommandOf(need, runtimeCommands) ?? need.runtime;
      const usesBuiltin =
        need.runtime === 'opencli' && (need.sources ?? []).some((one) => one.kind === 'builtin');
      const builtinCommands = usesBuiltin ? builtin.get(need.name) : undefined;
      const listed = probe.list?.find(
        (item): item is { readonly commands?: unknown; readonly version?: unknown } =>
          typeof item === 'object' && item !== null && String((item as { name?: unknown }).name) === need.name,
      );
      const hit = builtinCommands === undefined ? listed : { commands: builtinCommands };
      const baseRelease = releases.get(`${need.runtime}:${need.name}`);
      const siteVersion =
        builtinCommands === undefined &&
        typeof listed?.version === 'string' &&
        listed.version.trim() !== ''
          ? listed.version.trim()
          : undefined;
      const release = siteVersion === undefined ? baseRelease : { ...(baseRelease ?? {}), installed: siteVersion };
      return extensionStateOf({
        need,
        context,
        ...(hit === undefined ? {} : { hit }),
        ...(usesBuiltin ? { builtin: true } : {}),
        ...(hit === undefined && !usesBuiltin && probe.failure !== undefined ? { failure: probe.failure } : {}),
        command,
        ...(release === undefined ? {} : { release }),
        sources: index.sourcesOf('extension', need.name),
      });
    });

  return units.map((unit) => aggregate(unit.unit, unit.needs, statesOfUnit(unit)));
}
