import { now } from '../../runtime/time.js';
import type { Seam } from '../../seam/run.js';
import { productWrite } from '../../seam/intent.js';
import {
  VERSION_CHECK_FAILURE_TTL_MS,
  VERSION_CHECK_TIMEOUT_MS,
  VERSION_CHECK_TTL_MS,
  VERSION_CHECK_UNCONFIRMED_TTL_MS,
} from '../../../config/constants.js';
import { parseJsonLoose } from '../../../lib/text.js';
import { quoteShellArg } from '../../shell/shell-text.js';

export function cacheFlag(cacheDir: string | undefined): string {
  return cacheDir === undefined ? '' : ` --cache ${quoteShellArg(cacheDir)}`;
}

type ViewRead =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly reason: 'absent' | 'unknown' };

const ABSENT_MARKERS = ['E404', 'ERR_PNPM_FETCH_404', 'ETARGET', 'No match found', 'is not in this registry'] as const;

function absentIn(text: string): boolean {
  return ABSENT_MARKERS.some((marker) => text.includes(marker));
}

const WORKBENCH_SCOPE = '@dsh-workbench/';

export interface DepsEntry {
  readonly at: number;
  readonly reason: 'ok' | 'absent' | 'unknown';
  readonly names: readonly string[];
}

export type DepsRead =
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
  const pnpm = process.env.DSH_WB_PNPM?.trim() ?? '';
  return [`npm view ${spec} ${tail}`, `${pnpm === '' ? 'pnpm' : pnpm} view ${spec} ${tail}`];
}

async function depsOnce(seam: Seam, commands: readonly string[]): Promise<DepsRead> {
  let absent = false;
  for (const command of commands) {
    const result = await seam
      .run({
        command,
        intent: productWrite(),
        retry: 'safe',
        timeoutMs: VERSION_CHECK_TIMEOUT_MS,
        bestEffort: true,
      })
      .catch(() => undefined);
    if (result === undefined) continue;
    if (result.exitCode === 0) {
      const stdout = result.stdout.trim();
      if (stdout === '') return { ok: true, names: [] };
      const parsed = parseJsonLoose(stdout);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { ok: false, reason: 'unknown' };
      }
      return { ok: true, names: scopedNamesOf(parsed as Readonly<Record<string, unknown>>) };
    }
    if (!result.timedOut && absentIn(`${result.stderr}\n${result.stdout}`)) absent = true;
  }
  return { ok: false, reason: absent ? 'absent' : 'unknown' };
}

export async function depsOfVersion(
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

export async function viewOnce(seam: Seam, commands: readonly string[], timeoutMs = VERSION_CHECK_TIMEOUT_MS): Promise<ViewRead> {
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
    if (stdout !== '') return { ok: true, stdout };
    if (!result.timedOut && absentIn(`${result.stderr}\n${result.stdout}`)) absent = true;
  }
  return { ok: false, reason: absent ? 'absent' : 'unknown' };
}
