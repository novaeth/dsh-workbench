import { now } from '../../runtime/time.js';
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
import { quoteShellArg } from '../../shell/shell-text.js';
import { authHeaderOf } from '../npm/npm-auth.js';
import { candidatesOf } from '../../runtime/version/version-facts.js';
import { parseLedgerVersion, parseVersion } from './release-versions.js';

function cacheFlag(cacheDir: string | undefined): string {
  return cacheDir === undefined ? '' : ` --cache ${quoteShellArg(cacheDir)}`;
}

function npmViewLinesOf(rest: string): readonly string[] {
  const pnpm = process.env.DSH_WB_PNPM?.trim() ?? '';
  return [`npm view ${rest}`, `${pnpm === '' ? 'pnpm' : pnpm} view ${rest}`];
}

export { parseLedgerVersion } from './release-versions.js';

interface CacheEntry {
  readonly at: number;
  readonly value: string | undefined;
  readonly ttl: number;
}

type ViewRead =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly reason: 'absent' | 'unknown' };

const ABSENT_MARKERS = ['E404', 'ERR_PNPM_FETCH_404', 'ETARGET', 'No match found', 'is not in this registry'] as const;

function absentIn(text: string): boolean {
  return ABSENT_MARKERS.some((marker) => text.includes(marker));
}

const WORKBENCH_SCOPE = '@dsh-workbench/';

interface DepsEntry {
  readonly at: number;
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

function depsCommandOf(input: {
  readonly name: string;
  readonly version: string;
  readonly registry: string;
  readonly cacheDir?: string | undefined;
}): readonly string[] {
  const spec = quoteShellArg(`${input.name}@${input.version}`);
  const tail = `dependencies optionalDependencies --json --registry ${quoteShellArg(input.registry)}${cacheFlag(input.cacheDir)}`;
  return npmViewLinesOf(`${spec} ${tail}`);
}

async function depsOnce(seam: Seam, commands: readonly string[]): Promise<DepsRead> {
  const read = await viewOnce(seam, commands, VERSION_CHECK_TIMEOUT_MS, true);
  if (!read.ok) return read;
  if (read.stdout === '') return { ok: true, names: [] };
  const parsed = parseJsonLoose(read.stdout);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'unknown' };
  }
  return { ok: true, names: scopedNamesOf(parsed as Readonly<Record<string, unknown>>) };
}

async function depsOfVersion(
  cache: Map<string, DepsEntry>,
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
  const ttl =
    hit === undefined || hit.reason === 'ok'
      ? VERSION_CHECK_TTL_MS
      : hit.reason === 'unknown'
        ? VERSION_CHECK_UNCONFIRMED_TTL_MS
        : VERSION_CHECK_FAILURE_TTL_MS;
  if (!force && hit !== undefined && now() - hit.at < ttl) {
    return hit.reason === 'ok' ? { ok: true, names: hit.names } : { ok: false, reason: hit.reason };
  }
  const read = await depsOnce(seam, depsCommandOf({ name, version, registry, cacheDir }));
  cache.set(
    key,
    read.ok
      ? { at: now(), reason: 'ok', names: read.names }
      : { at: now(), reason: read.reason, names: [] },
  );
  return read;
}

async function viewOnce(
  seam: Seam,
  commands: readonly string[],
  timeoutMs = VERSION_CHECK_TIMEOUT_MS,
  acceptEmpty = false,
): Promise<ViewRead> {
  let absent = false;
  for (const command of commands) {
    const result = await seam
      .run({
        command,
        intent: productWrite(),
        retry: 'safe',
        timeoutMs,
        bestEffort: true,
      })
      .catch(() => undefined);
    if (result === undefined) continue;
    const stdout = result.exitCode === 0 ? result.stdout.trim() : '';
    if (stdout !== '' || (acceptEmpty && result.exitCode === 0)) return { ok: true, stdout };
    if (!result.timedOut && absentIn(`${result.stderr}\n${result.stdout}`)) absent = true;
  }
  return { ok: false, reason: absent ? 'absent' : 'unknown' };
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
  const latestCache = new Map<string, CacheEntry>();
  const existsCache = new Map<string, ExistsEntry>();
  const manifestCache = new Map<string, ManifestEntry>();
  const depsCache = new Map<string, DepsEntry>();
  const head = input.head ?? defaultHead;
  const ready = (call: { seam: Seam; name: string; version: string; registry: string; force: boolean; cacheDir?: string | undefined }) =>
    versionExists(existsCache, { ...call, head });
  const deps = (call: {
    seam: Seam;
    name: string;
    version: string;
    registry: string;
    force?: boolean;
    cacheDir?: string | undefined;
  }) => depsOfVersion(depsCache, call);

  return {
    latestVersion: async (options) => latestVersionOf(latestCache, ready, options),
    missingReleaseParts: async (options) => missingPartsOf(ready, deps, options),
    probeRelease: async (options) => probeOf(latestCache, ready, options),
    versionManifestOf: async (options) => manifestOfVersion(manifestCache, options),
    reset: () => {
      latestCache.clear();
      existsCache.clear();
      manifestCache.clear();
      depsCache.clear();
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
  readonly at: number;
  readonly value: Readonly<Record<string, unknown>> | undefined;
}

interface MissingPartsOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly registry: string;
  readonly version: string;
  readonly force?: boolean;
  readonly cacheDir?: string | undefined;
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

function viewCommandOf(input: {
  readonly name: string;
  readonly registry: string;
  readonly channels: readonly string[];
  readonly cacheDir?: string | undefined;
}): readonly string[] {
  const target = input.channels.length > 0
    ? `${quoteShellArg(input.name)} versions --json`
    : `${quoteShellArg(input.name)} version`;
  const tail = `--registry ${quoteShellArg(input.registry)}${cacheFlag(input.cacheDir)}`;
  return npmViewLinesOf(`${target} ${tail}`);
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
  const read = await viewOnce(
    input.seam,
    viewCommandOf({ name: input.name, registry: input.registry, channels: [], cacheDir: input.cacheDir }).slice(0, 1),
    REGISTRY_PROBE_TIMEOUT_MS,
  );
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

async function latestVersionOf(latestCache: Map<string, CacheEntry>, ready: ReadyOf, options: {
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
  if (!force && hit !== undefined && now() - hit.at < hit.ttl) return hit.value;

  let read: string | undefined;
  let unconfirmed = false;
  for (const command of viewCommandOf({ name, registry, channels: prereleaseChannels, cacheDir })) {
    const result = await viewOnce(seam, [command]);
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
  latestCache.set(key, { at: now(), value: read, ttl: cacheTtlOf(read, unconfirmed) });
  return read;
}

interface ExistsEntry {
  readonly at: number;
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

async function entryOf(input: {
  seam: Seam;
  name: string;
  version: string;
  registry: string;
  head: TarballHead;
  cacheDir?: string | undefined;
}): Promise<ExistsEntry> {
  const { seam, name, version, registry, head, cacheDir } = input;
  const commandsOf = (args: string): readonly string[] => {
    const tail = `${args} --registry ${quoteShellArg(registry)}${cacheFlag(cacheDir)}`;
    return npmViewLinesOf(`${quoteShellArg(`${name}@${version}`)} ${tail}`);
  };
  const tarball = await viewOnce(seam, commandsOf('dist.tarball'));
  if (!tarball.ok) return { at: now(), check: tarball.reason === 'absent' ? 'missing' : 'unknown' };
  return { at: now(), check: await tarballOk(head, tarball.stdout) };
}

async function versionExists(
  existsCache: Map<string, ExistsEntry>,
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
  if (!force && hit !== undefined && (hit.check === 'ready' || now() - hit.at < checkTtlOf(hit.check))) return hit;

  const entry = await entryOf(options);
  existsCache.set(key, entry);
  return entry;
}

async function manifestOfVersion(
  cache: Map<string, ManifestEntry>,
  options: VersionManifestOptions,
): Promise<Readonly<Record<string, unknown>> | undefined> {
  const { seam, name, version, registry, force = false, cacheDir } = options;
  const key = `${registry}|${name}@${version}`;
  const hit = cache.get(key);
  const ttl = hit?.value === undefined ? VERSION_CHECK_FAILURE_TTL_MS : VERSION_CHECK_TTL_MS;
  if (!force && hit !== undefined && now() - hit.at < ttl) return hit.value;
  const tail = `engines peerDependencies name --json --registry ${quoteShellArg(registry)}${cacheFlag(cacheDir)}`;
  const found = await viewOnce(seam, npmViewLinesOf(`${quoteShellArg(`${name}@${version}`)} ${tail}`));
  const parsed = found.ok ? parseJsonLoose(found.stdout) : undefined;
  const value =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Readonly<Record<string, unknown>>)
      : undefined;
  cache.set(key, { at: now(), value });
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
  },
): Promise<ReleasePartsCheck> {
  const { seam, name, registry, version, force = false, cacheDir } = options;
  const packages = new Set<string>();
  const missing = new Set<string>();
  const unconfirmed = new Set<string>();
  const queue: string[] = [name];
  while (queue.length > 0) {
    const part = queue.shift() as string;
    if (packages.has(part)) continue;
    packages.add(part);
    const read = await deps({ seam, name: part, version, registry, force, cacheDir });
    if (!read.ok) {
      (read.reason === 'absent' ? missing : unconfirmed).add(part);
      continue;
    }
    for (const dep of read.names) {
      if (!packages.has(dep)) queue.push(dep);
    }
    const entry = await ready({ seam, name: part, version, registry, force, cacheDir });
    if (entry.check === 'ready') continue;
    (entry.check === 'missing' ? missing : unconfirmed).add(part);
  }
  if (name === PLUGIN_ID) {
    for (const companion of WORKBENCH_RELEASE_COMPANIONS) {
      if (packages.has(companion)) continue;
      const entry = await ready({ seam, name: companion, version, registry, force, cacheDir });
      if (entry.check === 'ready') continue;
      (entry.check === 'missing' ? missing : unconfirmed).add(companion);
    }
  }
  return { packages: [...packages].sort(), missing: [...missing].sort(), unconfirmed: [...unconfirmed].sort() };
}


async function probeOf(
  latestCache: Map<string, CacheEntry>,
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
      : await latestVersionOf(latestCache, ready, {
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
