import { libsBinDir, opencliResultOf } from '@dsh-workbench/adapter-runtime';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { commandNamesMatch } from './command-name.js';
import { join } from 'node:path';
import { managedBinDirsOf, pathInManagedBins } from '../toolchain/managed-bins.js';
import { prependPath, runtimeSeedPaths } from '../toolchain/runtime-seed.js';
import {
  OPENCLI_TIMEOUT_MS,
  PROBE_TTL_MS,
  binScopeOf,
  builtinCommandsOf,
  buildSupplyIndex,
  NEED_KIND_SPECS,
  needIdOf,
  hostOsOf,
  noWrite,
  npmSourceOf,
  productWrite,
  quoteShellArgFor,
  toolLookupOf,
  mapWithLimit,
  readJsonObject,
  releaseRecordOf,
  releaseRecordPathOf,
  workbenchRoot,
} from '@dsh-workbench/shared/host';
import type {
  Seam,
  ExtensionNeed,
  LibNeed,
  BinNeed,
  Need,
  NeedProbeInput,
  NeedState,
  PluginRelease,
  RuntimePeerReport,
  SupplyIndex,
  UnitCapability,
} from '@dsh-workbench/shared/host';
import { npmRegistryOf, parseCommandRows, pluginListInvocation } from '@dsh-workbench/adapter-supply';
import { probeRelease } from './release-port.js';
import { createTimedMemo } from './probe-cache.js';
import { libStateKeyOf, probeLibs } from './probe-libs.js';
import { releaseLatestOf } from './probe-release-bins.js';
import { cliCatalogPath, currentInstallModel, installedUserAdapterSites } from '@dsh-workbench/adapter-runtime';
import { aggregate, binStateOf, envStateOf, extensionStateOf } from './probe-verdict.js';

export type { NeedProbeInput, NeedState, UnitCapability } from '@dsh-workbench/shared/host';

const BINARY_PROBE_TIMEOUT_MS = 5_000;
const PROBE_CONCURRENCY = 4;
const KNOWN_RUNTIMES: readonly string[] = ['opencli'];

export function parsePluginList(stdout: string): unknown[] | undefined {
  const parsed = opencliResultOf(stdout);
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === 'object' && parsed !== null && 'error' in parsed) return [];
  return /no plugins? installed/i.test(stdout) ? [] : undefined;
}

function passedThrough<T extends object>(value: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) if (item !== undefined) out[key] = item;
  return out as T;
}

function nodePlatformOf(platform: HostOs): NodeJS.Platform {
  return platform === 'other' ? process.platform : platform;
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

interface RuntimeProbe {
  readonly list?: readonly unknown[] | undefined;
  readonly failure?: string | undefined;
}

async function runtimeList(options: {
  seam: Seam;
  command: string;
  needsPlugins: boolean;
  platform: HostOs;
}): Promise<RuntimeProbe> {
  if (!options.needsPlugins) return {};
  if (currentInstallModel() === 'adapter') return adapterRuntimeList(options);
  const result = await options.seam
    .run({
      command: pluginListInvocation(options.command, (value) => quoteShellArgFor(value, options.platform)),
      intent: productWrite(),
      retry: 'safe',
      timeoutMs: OPENCLI_TIMEOUT_MS,
    })
    .then(
    (value) => ({
      ok: true as const,
      exitCode: value.exitCode,
      timedOut: value.timedOut,
      stdout: value.stdout,
      stderr: value.stderr,
    }),
    (error: unknown) => ({ ok: false as const, problem: String(error) }),
  );
  if (!result.ok) return { failure: `plugin list 没有启动：${result.problem}` };
  if (result.timedOut) {
    return { failure: `plugin list 超过 ${String(Math.round(OPENCLI_TIMEOUT_MS / 1000))} 秒没返回` };
  }
  if (result.exitCode !== 0) {
    const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-3).join(' | ');
    return {
      failure: `plugin list 退出码 ${String(result.exitCode)}${tail === '' ? '' : `：${tail}`}`,
    };
  }
  const list = parsePluginList(result.stdout);
  return list === undefined ? { failure: 'plugin list 的输出读不懂（不是 JSON 数组）' } : { list };
}

async function adapterRuntimeList(options: {
  seam: Seam;
  command: string;
  platform: HostOs;
}): Promise<RuntimeProbe> {
  const sites = installedUserAdapterSites();
  if (sites.length === 0) return { list: [] };
  const result = await options.seam
    .run({
      command: `${quoteShellArgFor(options.command, options.platform)} list --catalog -f json`,
      intent: productWrite(),
      retry: 'safe',
      timeoutMs: OPENCLI_TIMEOUT_MS,
    })
    .then(
      (value) => ({
        ok: true as const,
        exitCode: value.exitCode,
        timedOut: value.timedOut,
        stdout: value.stdout,
        stderr: value.stderr,
      }),
      (error: unknown) => ({ ok: false as const, problem: String(error) }),
    );
  if (!result.ok) return { failure: `opencli list 没有启动：${result.problem}` };
  if (result.timedOut) {
    return { failure: `opencli list 超过 ${String(Math.round(OPENCLI_TIMEOUT_MS / 1000))} 秒没返回` };
  }
  if (result.exitCode !== 0) {
    const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-3).join(' | ');
    return {
      failure: `opencli list 退出码 ${String(result.exitCode)}${tail === '' ? '' : `：${tail}`}`,
    };
  }
  const rows = parseCommandRows(result.stdout);
  if (rows === undefined) {
    return { failure: 'opencli list --catalog -f json 的输出读不懂（不是带 site / name 的命令）' };
  }
  return {
    list: sites.map((site) => ({
      name: site.name,
      version: site.version,
      commands: rows.filter((row) => row.site === site.name).map((row) => row.name),
    })),
  };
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
  options: { seam: Seam; force: boolean },
): Promise<ReadonlyMap<string, PluginRelease>> {
  const entries = [...index.entries.values()].filter(
    (entry) => entry.kind === 'extension' && !entry.conflicted,
  );
  const signals = await mapWithLimit(entries, PROBE_CONCURRENCY, async (entry) => {
    const source = npmSourceOf(entry.sources);
    if (source === undefined) return undefined;
    const registry = npmRegistryOf(source, process.env);
    return probeRelease({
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

function runtimeMismatchOf(report: RuntimePeerReport | undefined): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const problem of report?.peerProblems ?? []) found.set(problem.name, problem.range);
  return found;
}

function runtimeMismatchIn(
  needs: readonly Need[],
  problems: ReadonlyMap<string, string>,
): string | undefined {
  for (const need of needs) {
    if (need.kind !== 'extension' || need.required === false) continue;
    const range = problems.get(need.name);
    if (range === undefined) continue;
    return `插件 ${need.name} 只适配 ${range}，当前版本运行时和它对不上`;
  }
  return undefined;
}

const pendingProbes = new Map<string, Promise<UnitCapability[]>>();

function cacheKeyOf(commandKey: string, units: readonly NeedProbeInput[], unit: string): string {
  const scope = units.map((one) => one.unit).sort().join('|');
  return `${commandKey}:${scope}:${unit}`;
}

function commandKeyOf(
  runtimeCommands: Readonly<Record<string, string>>,
  platform: HostOs,
): string {
  return `${platform}:${Object.values(runtimeCommands).sort().join('|')}`;
}

function runtimeCommandOf(
  need: ExtensionNeed,
  runtimeCommands: Readonly<Record<string, string>>,
): string | undefined {
  const resolved = runtimeCommands[need.runtime];
  if (resolved !== undefined && resolved.trim() !== '') return resolved;
  return KNOWN_RUNTIMES.includes(need.runtime) ? need.runtime : undefined;
}

export async function probeUnits(options: {
  seam: Seam;
  runtimeCommands: Readonly<Record<string, string>>;
  units: readonly NeedProbeInput[];
  runtimeReport?: RuntimePeerReport | undefined;
  force?: boolean;
  platform?: HostOs | undefined;
  managedBinDirs?: readonly string[] | undefined;
  binRoot?: string | undefined;
  fetchLatest?: typeof fetch | undefined;
}): Promise<UnitCapability[]> {
  const { seam, runtimeCommands, units, force = false } = options;
  const platform = options.platform ?? hostOsOf();
  const commandKey = commandKeyOf(runtimeCommands, platform);

  const hits = units.map((unit) => unitCache.get(cacheKeyOf(commandKey, units, unit.unit)));
  if (!force && hits.every((hit) => hit !== undefined)) {
    return hits as UnitCapability[];
  }

  const key = `${commandKey}:${units.map((unit) => unit.unit).join('|')}`;
  if (!force) {
    const shared = pendingProbes.get(key);
    if (shared !== undefined) return shared;
  }

  const task = loadCapabilities(
    passedThrough({
      seam,
      runtimeCommands,
      units,
      force,
      platform,
      managedBinDirs: options.managedBinDirs,
      binRoot: options.binRoot,
      fetchLatest: options.fetchLatest,
      runtimeReport: options.runtimeReport,
    }),
  );
  pendingProbes.set(key, task);
  try {
    return await task;
  } finally {
    if (pendingProbes.get(key) === task) pendingProbes.delete(key);
  }
}

async function loadCapabilities(options: {
  seam: Seam;
  runtimeCommands: Readonly<Record<string, string>>;
  units: readonly NeedProbeInput[];
  runtimeReport?: RuntimePeerReport | undefined;
  force: boolean;
  platform: HostOs;
  managedBinDirs?: readonly string[] | undefined;
  binRoot?: string | undefined;
  fetchLatest?: typeof fetch | undefined;
}): Promise<UnitCapability[]> {
  const { seam, runtimeCommands, units, force, platform } = options;
  const adapterModel = currentInstallModel() === 'adapter';
  const index = buildSupplyIndex(units.map((unit) => ({ id: unit.unit, needs: unit.needs })), {
    env: process.env,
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

  const root = workbenchRoot();
  const probeEnv: NodeJS.ProcessEnv = { ...process.env };
  const seedPaths = runtimeSeedPaths(root, nodePlatformOf(platform));
  for (const dir of [seedPaths.opencliBinDir, libsBinDir(), seedPaths.entryDir]) prependPath(dir, probeEnv);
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
      lists.set(runtime, await runtimeList({ seam, command, needsPlugins, platform }));
    }),
  );
  const libProbes = probeLibs({ needs: libNeeds, seam, force, index });
  const releaseBinNeeds = units.flatMap((unit) =>
    unit.needs.filter(
      (need): need is BinNeed => need.kind === 'bin' && need.install?.kind === 'release',
    ),
  );
  const latestProbes = releaseLatestOf({
    needs: releaseBinNeeds,
    force,
    ...(options.fetchLatest === undefined ? {} : { fetchImpl: options.fetchLatest }),
  });
  const releaseProbes = releasesOf(index, { seam, force });
  const [, , libStates, releases, latestByRepo] = await Promise.all([
    binProbes,
    runtimeProbes,
    libProbes,
    releaseProbes,
    latestProbes,
  ]);
  const builtin = builtinCommandsOf(cliCatalogPath());

  const runtimeProblems = runtimeMismatchOf(options.runtimeReport);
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
        return binStateOf(need, present, recordOf(need.name), latestByRepo.get(repo), probe?.failure);
      }
      if (probeClass === 'env' && need.kind === 'env') return envStateOf(need, process.env[need.name]);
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
        adapterModel &&
        builtinCommands === undefined &&
        typeof listed?.version === 'string' &&
        listed.version.trim() !== ''
          ? listed.version.trim()
          : undefined;
      const release = siteVersion === undefined ? baseRelease : { ...(baseRelease ?? {}), installed: siteVersion };
      return extensionStateOf({
        need,
        ...(hit === undefined ? {} : { hit }),
        ...(usesBuiltin ? { builtin: true } : {}),
        ...(hit === undefined && !usesBuiltin && probe.failure !== undefined ? { failure: probe.failure } : {}),
        command,
        ...(release === undefined ? {} : { release }),
        sources: index.sourcesOf('extension', need.name),
      });
    });

  return units.map((unit) => {
    const capability = aggregate(
      unit.unit,
      unit.needs,
      statesOfUnit(unit),
      runtimeMismatchIn(unit.needs, runtimeProblems),
    );
    const cacheable =
      capability.status !== 'unchecked' &&
      !capability.needs.some((need) => need.kind === 'bin' && need.status === 'unchecked');
    if (cacheable) {
      unitCache.set(cacheKeyOf(commandKeyOf(runtimeCommands, platform), units, unit.unit), capability);
    }
    return capability;
  });
}

export async function probeUnitCommands(options: {
  seam: Seam;
  runtimeCommands?: Readonly<Record<string, string>> | undefined;
  runtimeReport?: RuntimePeerReport | undefined;
  unit: NeedProbeInput;
  force?: boolean;
  catalog?: readonly NeedProbeInput[];
  platform?: HostOs | undefined;
}): Promise<UnitCapability> {
  const units = options.catalog === undefined ? [options.unit] : options.catalog;
  const all = await probeUnits(
    passedThrough({
      seam: options.seam,
      runtimeCommands: options.runtimeCommands ?? {},
      units,
      runtimeReport: options.runtimeReport,
      force: options.force,
      platform: options.platform,
    }),
  );
  const found = all.find((item) => item.unit === options.unit.unit);
  return (
    found ?? aggregate(options.unit.unit, options.unit.needs, [])
  );
}

const unitCache = createTimedMemo<UnitCapability>(PROBE_TTL_MS);

export const resetProbeCache = (): void => {
  unitCache.clear();
  pendingProbes.clear();
};
