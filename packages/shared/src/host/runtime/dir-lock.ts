import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import lockfile from 'proper-lockfile';
import { ensureDir, writeTextFile } from './fs/fs-write.js';
import { outcomeOf } from './outcome.js';
import { now } from './time.js';
import { sleep } from './wait.js';
import { looseRecordOrUndefined } from '../../contract/guards.js';

export interface DirLockOptions {
  readonly staleMs?: number | undefined;
  readonly waitMs?: number | undefined;
  readonly pollMs?: number | undefined;
  readonly absentGraceMs?: number | undefined;
  readonly realpath?: boolean | undefined;
  readonly updateMs?: number | undefined;
  readonly lockSuffix?: string | undefined;
  readonly targetKind?: 'dir' | 'file' | undefined;
  readonly skipIfBusy?: boolean | undefined;
  readonly reclaim?: ((lockPath: string) => boolean) | undefined;
}

export interface DirLockSyncOptions extends DirLockOptions {
  readonly ignoreReleaseErrors?: boolean | undefined;
}

export type LockDirWrite = (path: string, text: string) => void;

interface LockState {
  readonly deadline: number;
  absentSince: number | undefined;
  reclaimed: boolean;
}

type LockFailurePlan =
  | { readonly kind: 'retry' }
  | { readonly kind: 'wait'; readonly waitMs: number }
  | { readonly kind: 'throw' }
  | { readonly kind: 'skip' };

const DEFAULT_STALE_MS = 30_000;
const DEFAULT_POLL_MS = 100;
const DEFAULT_ABSENT_GRACE_MS = 2_000;

function codeOf(error: unknown): string {
  const code = looseRecordOrUndefined(error)?.['code'];
  return typeof code === 'string' ? code : '';
}

function isTransientLockError(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'EPERM' || code === 'EEXIST';
}

export function isLockContention(error: unknown, locked: boolean): boolean {
  const code = codeOf(error);
  if (code === 'ELOCKED') return true;
  return (code === 'EPERM' || code === 'EEXIST') && locked;
}

function lockPathOf(target: string, options: DirLockOptions): string {
  return `${target}${options.lockSuffix ?? '.lock'}`;
}

function lockOptionsOf(target: string, options: DirLockOptions): lockfile.LockOptions {
  const update = options.updateMs;
  return {
    realpath: options.realpath ?? true,
    stale: options.staleMs ?? DEFAULT_STALE_MS,
    ...(update === undefined ? {} : { update }),
    retries: 0,
    lockfilePath: lockPathOf(target, options),
  };
}

function prepareTarget(target: string, options: DirLockOptions): void {
  if (options.targetKind === 'file') ensureDir(dirname(target));
  else ensureDir(target);
}

function initialStateOf(options: DirLockOptions): LockState {
  return {
    deadline: now() + Math.max(0, options.waitMs ?? 0),
    absentSince: undefined,
    reclaimed: false,
  };
}

function planLockFailure(
  error: unknown,
  state: LockState,
  lockPath: string,
  options: DirLockOptions,
): LockFailurePlan {
  const at = now();
  const contention = isLockContention(error, existsSync(lockPath));
  if (contention && !state.reclaimed && options.reclaim?.(lockPath) === true) {
    state.reclaimed = true;
    return { kind: 'retry' };
  }
  if (!contention) {
    if (!isTransientLockError(error)) return { kind: 'throw' };
    state.absentSince ??= at;
    if (at - state.absentSince > (options.absentGraceMs ?? DEFAULT_ABSENT_GRACE_MS)) return { kind: 'throw' };
  } else {
    state.absentSince = undefined;
  }
  if (at >= state.deadline) return contention && options.skipIfBusy === true ? { kind: 'skip' } : { kind: 'throw' };
  return { kind: 'wait', waitMs: Math.min(options.pollMs ?? DEFAULT_POLL_MS, Math.max(0, state.deadline - at)) };
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function withDirLockSync<T>(target: string, run: () => T, options: DirLockSyncOptions & { readonly skipIfBusy: true }): T | undefined;
export function withDirLockSync<T>(target: string, run: () => T, options?: DirLockSyncOptions): T;
export function withDirLockSync<T>(target: string, run: () => T, options: DirLockSyncOptions = {}): T | undefined {
  prepareTarget(target, options);
  const lockPath = lockPathOf(target, options);
  const lockOptions = lockOptionsOf(target, options);
  const state = initialStateOf(options);
  let release: (() => void) | undefined;
  for (;;) {
    try {
      release = lockfile.lockSync(target, lockOptions);
      break;
    } catch (error) {
      const plan = planLockFailure(error, state, lockPath, options);
      if (plan.kind === 'wait') sleepSync(plan.waitMs);
      else if (plan.kind === 'skip') return undefined;
      else if (plan.kind === 'throw') throw error;
    }
  }
  if (release === undefined) return undefined;
  const held = release;
  try {
    return run();
  } finally {
    if (options.ignoreReleaseErrors === true) outcomeOf(held);
    else held();
  }
}

export function withDirLock<T>(target: string, run: () => T | Promise<T>, options: DirLockOptions & { readonly skipIfBusy: true }): Promise<T | undefined>;
export function withDirLock<T>(target: string, run: () => T | Promise<T>, options?: DirLockOptions): Promise<T>;
export async function withDirLock<T>(target: string, run: () => T | Promise<T>, options: DirLockOptions = {}): Promise<T | undefined> {
  prepareTarget(target, options);
  const lockPath = lockPathOf(target, options);
  const lockOptions = lockOptionsOf(target, options);
  const state = initialStateOf(options);
  let release: (() => Promise<void>) | undefined;
  for (;;) {
    try {
      release = await lockfile.lock(target, lockOptions);
      break;
    } catch (error) {
      const plan = planLockFailure(error, state, lockPath, options);
      if (plan.kind === 'throw') throw error;
      if (plan.kind === 'skip') return undefined;
      if (plan.kind === 'wait') await sleep(plan.waitMs);
    }
  }
  if (release === undefined) return undefined;
  const held = release;
  try {
    return await run();
  } finally {
    await held();
  }
}

export function lockFieldOf(dir: string, name: string): string {
  const read = outcomeOf(() => readFileSync(join(dir, name), 'utf8'));
  return read.ok ? (read.value.split('\n')[0]?.trim() ?? '') : '';
}

export function lockDirStaleOf(dir: string, staleMs: number, at: number): boolean {
  const heartbeat = join(dir, 'heartbeat');
  const stamp = existsSync(heartbeat) ? heartbeat : dir;
  const stats = outcomeOf(() => statSync(stamp));
  return stats.ok ? at - stats.value.mtimeMs > staleMs : false;
}

export function removeLockDir(dir: string): void {
  outcomeOf(() => rmSync(dir, { recursive: true, force: true }));
}

export function discardLockDir(dir: string, owner: string): void {
  if (owner === '') return;
  const held = lockFieldOf(dir, 'owner');
  if (held !== '' && held !== owner) return;
  removeLockDir(dir);
}

export type LockDirClaim = 'acquired' | 'exists' | 'unwritable';

export function claimLockDir(
  dir: string,
  fields: Readonly<Record<string, string>>,
  write: LockDirWrite = writeTextFile,
): LockDirClaim {
  if (!outcomeOf(() => mkdirSync(dir)).ok) return existsSync(dir) ? 'exists' : 'unwritable';
  const owner = (fields['owner'] ?? '').trim();
  for (const [name, value] of Object.entries(fields)) {
    if (!outcomeOf(() => write(join(dir, name), value)).ok) {
      discardLockDir(dir, owner);
      return 'unwritable';
    }
  }
  return 'acquired';
}

export function reclaimEmptyLockDir(lockDir: string, olderThanMs: number, at: number = now()): boolean {
  const info = outcomeOf(() => statSync(lockDir));
  if (!info.ok || !info.value.isDirectory()) return false;
  if (at - info.value.mtimeMs < olderThanMs) return false;
  const entries = outcomeOf(() => readdirSync(lockDir));
  if (!entries.ok || entries.value.length > 0) return false;
  return outcomeOf(() => rmdirSync(lockDir)).ok;
}
