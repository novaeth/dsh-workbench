import type { Seam } from '../../seam/run.js';
import { productWrite } from '../../seam/intent.js';
import type { PluginRelease } from '../../../contract/unit.js';

import {
  LEDGER_READ_TIMEOUT_MS,
  PLUGIN_ID,
  REGISTRY_PROBE_TIMEOUT_MS,
  VERSION_CHECK_FAILURE_TTL_MS,
  VERSION_CHECK_TIMEOUT_MS,
  VERSION_CHECK_TTL_MS,
  VERSION_CHECK_UNCONFIRMED_TTL_MS,
  WORKBENCH_RELEASE_COMPANIONS,
} from '../../../config/constants.js';
import { isNewerVersion } from '../../runtime/version/version.js';
import { parseJsonLoose } from '../../../lib/text.js';
import { mapWithLimit } from '../../../lib/concurrency.js';
import { quoteShellArg } from '../../platform/ops/shell-text.js';
import { authHeaderOf } from '../npm/npm-auth.js';
import { createRegistryView, type RegistryView, type TimedCache } from '../npm/registry-view.js';
import { candidatesOf } from '../../runtime/version/version-facts.js';
import { parseLedgerVersion, parseVersion } from './release-versions.js';

function cacheFlag(cacheDir: string | undefined): string {
  return cacheDir === undefined ? '' : ` --cache ${quoteShellArg(cacheDir)}`;
}

export { parseLedgerVersion } from './release-versions.js';

interface CacheEntry {
  readonly value: string | undefined;
}

const WORKBENCH_SCOPE = '@dsh-workbench/';

interface DepsEntry {
  readonly reason: 'ok' | 'absent' | 'unknown';
  readonly names: readonly string[];
}

type DepsRead =
  | { readonly ok: true; readonly names: readonly string[] }
  | { readonly ok: false; readonly reason: 'absent' | 'unknown' };

function scopedNamesOf(value: Readonly<Record<string, unknown>>): readonly string[] {
  const nested = ['dependencies', 'optionalDependencies']
    .map((key) => value[key])
    .filter((one): one is Readonly<Record<string, unknown>> => typeof one === 'object' && one !== null && !Array.isArray(one));
  const source = nested.length > 0 ? nested : [value];
  const names = new Set<string>();
  for (const record of source) {
    for (const name of Object.keys(record)) {
      if (name.startsWith(WORKBENCH_SCOPE)) names.add(name);
    }
  }
  return [...names].sort();
}

async function depsOnce(
  view: RegistryView,
  seam: Seam,
  options: {
    readonly name: string;
    readonly version: string;
    readonly registry: string;
    readonly cacheDir?: string | undefined;
  },
): Promise<DepsRead> {
  const read = await view.read({
    seam,
    target: `${options.name}@${options.version}`,
    fields: ['dependencies', 'optionalDependencies'],
    json: true,
    registry: options.registry,
    ...(options.cacheDir === undefined ? {} : { cacheDir: options.cacheDir }),
    timeoutMs: VERSION_CHECK_TIMEOUT_MS,
    fallback: 'pnpm',
    acceptEmpty: true,
  });
  if (!read.ok) return read;
  if (read.stdout === '') return { ok: true, names: [] };
  const parsed = parseJsonLoose(read.stdout);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'unknown' };
  }
  return { ok: true, names: scopedNamesOf(parsed as Readonly<Record<string, unknown>>) };
}

async function depsOfVersion(
  cache: TimedCache<DepsEntry>,
  view: RegistryView,
  options: {
    readonly seam: Seam;
    readonly name: string;
    readonly version: string;
    readonly registry: string;
    readonly force?: boolean;
    readonly cacheDir?: string | undefined;
  },
): Promise<DepsRead> {
  const { seam, name, version, registry, force = false, cacheDir } = options;
  const key = `${registry}|${name}@${version}`;
  const hit = cache.get(key);
  if (!force && hit !== undefined) {
    return hit.reason === 'ok' ? { ok: true, names: hit.names } : { ok: false, reason: hit.reason };
  }
  const read = await depsOnce(view, seam, { name, version, registry, cacheDir });
  cache.set(
    key,
    read.ok
      ? { reason: 'ok', names: read.names }
      : { reason: read.reason, names: [] },
    read.ok
      ? VERSION_CHECK_TTL_MS
      : read.reason === 'unknown'
        ? VERSION_CHECK_UNCONFIRMED_TTL_MS
        : VERSION_CHECK_FAILURE_TTL_MS,
  );
  return read;
}

function cacheTtlOf(read: string | undefined, unconfirmed: boolean): number {
  if (read !== undefined) return VERSION_CHECK_TTL_MS;
  return unconfirmed ? VERSION_CHECK_UNCONFIRMED_TTL_MS : VERSION_CHECK_FAILURE_TTL_MS;
}

function checkTtlOf(check: Exclude<ReleaseProbeVerdict, 'ready'>): number {
  return check === 'unknown' ? VERSION_CHECK_UNCONFIRMED_TTL_MS : VERSION_CHECK_FAILURE_TTL_MS;
}


export interface ReleaseProbe {
  latestVersion(options: LatestVersionOptions): Promise<string | undefined>;
  missingReleaseParts(options: MissingPartsOptions): Promise<ReleasePartsCheck>;
  probeRelease(options: ProbeReleaseOptions): Promise<PluginRelease | undefined>;
  versionManifestOf(options: VersionManifestOptions): Promise<Readonly<Record<string, unknown>> | undefined>;
  reset(): void;
}

export function createReleaseProbe(input: { readonly head?: TarballHead | undefined } = {}): ReleaseProbe {
  const view = createRegistryView();
  const latestCache = view.cache<CacheEntry>();
  const existsCache = view.cache<ExistsEntry>();
  const manifestCache = view.cache<ManifestEntry>();
  const depsCache = view.cache<DepsEntry>();
  const head = input.head ?? defaultHead;
  const ready = (call: { seam: Seam; name: string; version: string; registry: string; force: boolean; cacheDir?: string | undefined }) =>
    versionExists(existsCache, view, { ...call, head });
  const deps = (call: {
    seam: Seam;
    name: string;
    version: string;
    registry: string;
    force?: boolean;
    cacheDir?: string | undefined;
  }) => depsOfVersion(depsCache, view, call);

  return {
    latestVersion: async (options) => latestVersionOf(latestCache, view, ready, options),
    missingReleaseParts: async (options) => missingPartsOf(ready, deps, options),
    probeRelease: async (options) => probeOf(latestCache, view, ready, options),
    versionManifestOf: async (options) => manifestOfVersion(manifestCache, view, options),
    reset: () => {
      view.reset();
    },
  };
}

interface LatestVersionOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly registry: string;
  readonly force?: boolean;
  readonly prereleaseChannels?: readonly string[];
  readonly cacheDir?: string | undefined;
}

interface VersionManifestOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly version: string;
  readonly registry: string;
  readonly force?: boolean;
  readonly cacheDir?: string | undefined;
}

interface ManifestEntry {
  readonly value: Readonly<Record<string, unknown>> | undefined;
}

interface MissingPartsOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly registry: string;
  readonly version: string;
  readonly force?: boolean;
  readonly cacheDir?: string | undefined;
  readonly rootReady?: boolean | undefined;
}

interface ProbeReleaseOptions {
  readonly seam: Seam;
  readonly package: string;
  readonly registry?: string | undefined;
  readonly force?: boolean;
  readonly check?: boolean;
  readonly prereleaseChannels?: readonly string[];
  readonly cacheDir?: string | undefined;
  readonly prefix?: string | undefined;
}

export type RegistryPackageProbe =
  | { readonly status: 'found'; readonly version?: string }
  | { readonly status: 'not-found' }
  | { readonly status: 'unreachable' };

export async function probeRegistryPackage(input: {
  readonly seam: Seam;
  readonly name: string;
  readonly registry: string;
  readonly cacheDir?: string | undefined;
}): Promise<RegistryPackageProbe> {
  const read = await createRegistryView().read({
    seam: input.seam,
    target: input.name,
    fields: ['version'],
    json: false,
    registry: input.registry,
    ...(input.cacheDir === undefined ? {} : { cacheDir: input.cacheDir }),
    timeoutMs: REGISTRY_PROBE_TIMEOUT_MS,
    fallback: 'never',
  });
  if (!read.ok) return { status: read.reason === 'absent' ? 'not-found' : 'unreachable' };
  const version = parseVersion(read.stdout);
  return { status: 'found', ...(version === undefined ? {} : { version }) };
}

type ReadyOf = (call: {
  seam: Seam;
  name: string;
  version: string;
  registry: string;
  force: boolean;
  cacheDir?: string | undefined;
}) => Promise<ExistsEntry>;

async function latestVersionOf(latestCache: TimedCache<CacheEntry>, view: RegistryView, ready: ReadyOf, options: {
  seam: Seam;
  name: string;
  registry: string;
  force?: boolean;
  prereleaseChannels?: readonly string[];
  cacheDir?: string | undefined;
}): Promise<string | undefined> {
  const { seam, name, registry, force = false, prereleaseChannels = [], cacheDir } = options;
  const key = `${registry}|${name}|${prereleaseChannels.join(',') || 'stable'}`;
  const hit = latestCache.get(key);
  if (!force && hit !== undefined) return hit.value;

  let read: string | undefined;
  let unconfirmed = false;
  for await (const result of view.readEach({
    seam,
    target: name,
    fields: prereleaseChannels.length > 0 ? ['versions'] : ['version'],
    json: prereleaseChannels.length > 0,
    registry,
    ...(cacheDir === undefined ? {} : { cacheDir }),
    timeoutMs: VERSION_CHECK_TIMEOUT_MS,
    fallback: 'pnpm',
  })) {
    const found = result.ok ? candidatesOf(result.stdout, prereleaseChannels) : [];
    for (const version of found.slice(0, MAX_TARBALL_PROBES)) {
      const entry = await ready({ seam, name, version, registry, force, cacheDir });
      if (entry.check === 'ready') {
        read = version;
        break;
      }
      if (entry.check === 'unknown') {
        unconfirmed = true;
        break;
      }
    }
    if (read !== undefined || unconfirmed) break;
  }
  latestCache.set(key, { value: read }, cacheTtlOf(read, unconfirmed));
  return read;
}

interface ExistsEntry {
  readonly check: ReleaseProbeVerdict;
}

export type ReleaseProbeVerdict = 'ready' | 'missing' | 'unknown';

export type TarballHead = (url: string) => Promise<ReleaseProbeVerdict>;

export interface ReleasePartsCheck {
  readonly packages: readonly string[];
  readonly missing: readonly string[];
  readonly unconfirmed: readonly string[];
}

const HEAD_ATTEMPT_TIMEOUT_MS = 8000;

const HEAD_ATTEMPTS = 2;

const HEAD_RETRY_WAIT_MS = 300;

const MAX_TARBALL_PROBES = 3;

const MISSING_PARTS_CONCURRENCY = 4;

function verdictOf(response: Response): ReleaseProbeVerdict {
  if (response.ok || response.status === 401 || response.status === 403) return 'ready';
  if (response.status === 404 || response.status === 410) return 'missing';
  return 'unknown';
}

function headOnce(url: string): Promise<ReleaseProbeVerdict> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEAD_ATTEMPT_TIMEOUT_MS);
  const authorization = authHeaderOf(url);
  return fetch(url, {
    method: 'HEAD',
    signal: controller.signal,
    ...(authorization === undefined ? {} : { headers: { authorization } }),
  })
    .then(verdictOf)
    .catch((): ReleaseProbeVerdict => 'unknown')
    .finally(() => {
      clearTimeout(timer);
    });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function defaultHead(url: string): Promise<ReleaseProbeVerdict> {
  let verdict = await headOnce(url);
  for (let attempt = 1; attempt < HEAD_ATTEMPTS && verdict === 'unknown'; attempt += 1) {
    await wait(HEAD_RETRY_WAIT_MS);
    verdict = await headOnce(url);
  }
  return verdict;
}

async function tarballOk(head: TarballHead, url: string): Promise<ReleaseProbeVerdict> {
  if (url === '') return 'missing';
  return head(url);
}

async function entryOf(view: RegistryView, input: {
  seam: Seam;
  name: string;
  version: string;
  registry: string;
  head: TarballHead;
  cacheDir?: string | undefined;
}): Promise<ExistsEntry> {
  const { seam, name, version, registry, head, cacheDir } = input;
  const tarball = await view.read({
    seam,
    target: `${name}@${version}`,
    fields: ['dist.tarball'],
    json: false,
    registry,
    ...(cacheDir === undefined ? {} : { cacheDir }),
    timeoutMs: VERSION_CHECK_TIMEOUT_MS,
    fallback: 'pnpm',
  });
  if (!tarball.ok) return { check: tarball.reason === 'absent' ? 'missing' : 'unknown' };
  return { check: await tarballOk(head, tarball.stdout) };
}

async function versionExists(
  existsCache: TimedCache<ExistsEntry>,
  view: RegistryView,
  options: {
    seam: Seam;
    name: string;
    version: string;
    registry: string;
    head: TarballHead;
    force?: boolean;
    cacheDir?: string | undefined;
  },
): Promise<ExistsEntry> {
  const { force = false } = options;
  const key = `${options.registry}|${options.name}@${options.version}`;
  const hit = existsCache.get(key);
  if (!force && hit !== undefined) return hit;

  const entry = await entryOf(view, options);
  existsCache.set(key, entry, entry.check === 'ready' ? Number.POSITIVE_INFINITY : checkTtlOf(entry.check));
  return entry;
}

async function manifestOfVersion(
  cache: TimedCache<ManifestEntry>,
  view: RegistryView,
  options: VersionManifestOptions,
): Promise<Readonly<Record<string, unknown>> | undefined> {
  const { seam, name, version, registry, force = false, cacheDir } = options;
  const key = `${registry}|${name}@${version}`;
  const hit = cache.get(key);
  if (!force && hit !== undefined) return hit.value;
  const found = await view.read({
    seam,
    target: `${name}@${version}`,
    fields: ['engines', 'peerDependencies', 'name'],
    json: true,
    registry,
    ...(cacheDir === undefined ? {} : { cacheDir }),
    timeoutMs: VERSION_CHECK_TIMEOUT_MS,
    fallback: 'pnpm',
  });
  const parsed = found.ok ? parseJsonLoose(found.stdout) : undefined;
  const value =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Readonly<Record<string, unknown>>)
      : undefined;
  cache.set(key, { value }, value === undefined ? VERSION_CHECK_FAILURE_TTL_MS : VERSION_CHECK_TTL_MS);
  return value;
}

async function missingPartsOf(
  ready: ReadyOf,
  deps: (call: {
    readonly seam: Seam;
    readonly name: string;
    readonly version: string;
    readonly registry: string;
    readonly force?: boolean;
    readonly cacheDir?: string | undefined;
  }) => Promise<DepsRead>,
  options: {
    seam: Seam;
    name: string;
    registry: string;
    version: string;
    force?: boolean;
    cacheDir?: string | undefined;
    rootReady?: boolean | undefined;
  },
): Promise<ReleasePartsCheck> {
  const { seam, name, registry, version, force = false, cacheDir, rootReady = false } = options;
  const packages = new Set<string>();
  const missing = new Set<string>();
  const unconfirmed = new Set<string>();
  const probe = async (part: string) => {
    const call = { seam, name: part, version, registry, force, cacheDir };
    const exists = rootReady && part === name ? Promise.resolve<ExistsEntry>({ check: 'ready' }) : ready(call);
    const [read, entry] = await Promise.all([deps(call), exists]);
    return { read, entry };
  };
  const companions =
    name === PLUGIN_ID
      ? WORKBENCH_RELEASE_COMPANIONS.map(async (companion) => ({
          companion,
          entry: await ready({ seam, name: companion, version, registry, force, cacheDir }),
        }))
      : [];
  let frontier = [name];
  while (frontier.length > 0) {
    const fresh = frontier.filter((part) => !packages.has(part));
    for (const part of fresh) packages.add(part);
    const results = await mapWithLimit(fresh, MISSING_PARTS_CONCURRENCY, async (part) => {
      return { part, ...(await probe(part)) };
    });
    const next: string[] = [];
    for (const { part, read, entry } of results) {
      if (!read.ok) {
        (read.reason === 'absent' ? missing : unconfirmed).add(part);
        continue;
      }
      if (entry.check !== 'ready') {
        (entry.check === 'missing' ? missing : unconfirmed).add(part);
      }
      for (const dep of read.names) {
        if (!packages.has(dep) && !next.includes(dep)) next.push(dep);
      }
    }
    frontier = next;
  }
  for (const { companion, entry } of await Promise.all(companions)) {
    if (packages.has(companion) || entry.check === 'ready') continue;
    (entry.check === 'missing' ? missing : unconfirmed).add(companion);
  }
  return { packages: [...packages].sort(), missing: [...missing].sort(), unconfirmed: [...unconfirmed].sort() };
}


async function probeOf(
  latestCache: TimedCache<CacheEntry>,
  view: RegistryView,
  ready: ReadyOf,
  options: {
  seam: Seam;
  package: string;
  registry?: string | undefined;
  force?: boolean;
  check?: boolean;
  prereleaseChannels?: readonly string[];
  cacheDir?: string | undefined;
  prefix?: string | undefined;
}): Promise<PluginRelease | undefined> {
  const { seam, package: pkg, registry, force = false, check = true, prereleaseChannels = [], cacheDir, prefix } = options;
  if (pkg === "") return undefined;

  const ledger = await seam
    .run({
      command: `npm ls --prefix ${quoteShellArg(prefix ?? '')} ${quoteShellArg(pkg)} --json --depth=0${cacheFlag(cacheDir)}`,
      intent: productWrite(),
      retry: 'safe',
      timeoutMs: LEDGER_READ_TIMEOUT_MS,
      bestEffort: true,
    })
    .catch(() => undefined);
  const installed =
    ledger === undefined ? undefined : parseLedgerVersion(ledger.stdout, pkg);
  if (installed === undefined) return undefined;

  const source =
    registry === undefined || registry.trim() === ""
      ? undefined
      : registry.trim();
  const latest =
    source === undefined || !check
      ? undefined
      : await latestVersionOf(latestCache, view, ready, {
          seam,
          name: pkg,
          registry: source,
          force,
          prereleaseChannels,
          cacheDir,
        });

  const newer = latest !== undefined && isNewerVersion(latest, installed) ? latest : undefined;

  return {
    installed,
    ...(newer === undefined ? {} : { latest: newer }),
  };
}
