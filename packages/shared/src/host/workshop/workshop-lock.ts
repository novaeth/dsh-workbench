import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeTextFile } from '../runtime/fs/fs-write.js';
import { recordOf } from '../../contract/guards.js';
import { outcomeOf, readJson } from './workshop-util.js';

const LOCK_STALE_MINUTES = 15;
const LOCK_STALE_MS = LOCK_STALE_MINUTES * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;
export const LOCK_WAIT_MS = 5000;

export interface WorkshopLockRuntime {
  readonly paths: { readonly syncLock: string };
  readonly log: (line: string) => void;
  readonly sleep: (ms: number) => void | Promise<void>;
  readonly waitMs: number;
  readonly now: () => number;
}

export interface LockOutcome {
  readonly kind: 'acquired' | 'same-target' | 'other-target' | 'unwritable';
  readonly owner: string;
}

type LockWrite = (path: string, text: string) => void;

function lockField(lock: string, name: string): string {
  const read = outcomeOf(() => readFileSync(join(lock, name), 'utf8'));
  return read.ok ? (read.value.split('\n')[0]?.trim() ?? '') : '';
}

function lockOwner(lock: string): string {
  return lockField(lock, 'owner');
}

function lockStale(lock: string, now: number): boolean {
  const heartbeat = join(lock, 'heartbeat');
  const stamp = existsSync(heartbeat) ? heartbeat : lock;
  const stats = outcomeOf(() => statSync(stamp));
  return stats.ok ? now - stats.value.mtimeMs > LOCK_STALE_MS : false;
}

function processAliveOutcomeOf(pid: number): { readonly ok: true } | { readonly ok: false; readonly code: string } {
  try {
    process.kill(pid, 0);
    return { ok: true };
  } catch (error) {
    const code = recordOf(error)?.['code'];
    return { ok: false, code: typeof code === 'string' ? code : '' };
  }
}

function legacyLockHeld(lock: string): boolean {
  const parsed = recordOf(readJson(lock));
  const pid = parsed?.['pid'];
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  const alive = processAliveOutcomeOf(pid);
  return alive.ok || alive.code === 'EPERM';
}

function writeLockMetadata(lock: string, targetVersion: string, owner: string, write: LockWrite): boolean {
  if (!outcomeOf(() => write(join(lock, 'target'), `${targetVersion}\n`)).ok) return false;
  if (!outcomeOf(() => write(join(lock, 'owner'), `${owner}\n`)).ok) return false;
  return outcomeOf(() => write(join(lock, 'heartbeat'), '')).ok;
}

function deleteLock(lock: string): void {
  outcomeOf(() => rmSync(lock, { recursive: true, force: true }));
}

function discardNewLock(lock: string, owner: string): void {
  if (owner === '') return;
  const held = lockOwner(lock);
  if (held !== '' && held !== owner) return;
  deleteLock(lock);
}

async function waitForLock(runtime: WorkshopLockRuntime, held: string, targetVersion: string): Promise<void> {
  runtime.log(`→ 自愈锁正在装 ${held === '' ? '未知' : held} 那一代，我方目标是 ${targetVersion} —— 等 ${secondsOf(runtime.waitMs)} 秒再抢一次`);
  await runtime.sleep(runtime.waitMs);
}

export async function acquireLock(
  runtime: WorkshopLockRuntime,
  targetVersion: string,
  write: LockWrite = writeTextFile,
): Promise<LockOutcome> {
  let attempt = 0;
  let waited = false;
  while (attempt < 2) {
    if (outcomeOf(() => mkdirSync(runtime.paths.syncLock)).ok) {
      const owner = `${process.pid}-${randomUUID()}`;
      if (!writeLockMetadata(runtime.paths.syncLock, targetVersion, owner, write)) {
        discardNewLock(runtime.paths.syncLock, owner);
        return { kind: 'unwritable', owner: '' };
      }
      return { kind: 'acquired', owner };
    }
    const stats = outcomeOf(() => statSync(runtime.paths.syncLock));
    if (!stats.ok) return { kind: 'unwritable', owner: '' };
    if (!stats.value.isDirectory()) {
      if (legacyLockHeld(runtime.paths.syncLock)) {
        if (!waited) {
          await waitForLock(runtime, '', targetVersion);
          waited = true;
          continue;
        }
        return { kind: 'other-target', owner: '' };
      }
      if (!outcomeOf(() => unlinkSync(runtime.paths.syncLock)).ok) return { kind: 'unwritable', owner: '' };
      attempt += 1;
      continue;
    }
    if (lockStale(runtime.paths.syncLock, runtime.now())) {
      runtime.log(`→ 自愈锁超过 ${LOCK_STALE_MINUTES} 分钟没有进度（心跳也没动过），当持锁者已崩，清掉重抢`);
      outcomeOf(() => rmSync(runtime.paths.syncLock, { recursive: true, force: true }));
      attempt += 1;
      continue;
    }
    const held = lockField(runtime.paths.syncLock, 'target');
    if (held === targetVersion) return { kind: 'same-target', owner: '' };
    if (!waited) {
      await waitForLock(runtime, held, targetVersion);
      waited = true;
      continue;
    }
    return { kind: 'other-target', owner: '' };
  }
  return { kind: 'same-target', owner: '' };
}

function secondsOf(ms: number): string {
  return String(ms / 1000);
}

export function startHeartbeat(lock: string, owner: string): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    if (lockOwner(lock) !== owner) {
      clearInterval(timer);
      return;
    }
    if (!outcomeOf(() => writeTextFile(join(lock, 'heartbeat'), '')).ok) clearInterval(timer);
  }, HEARTBEAT_MS);
  timer.unref();
  return timer;
}

export function releaseLock(lock: string, owner: string): void {
  if (owner === '' || lockOwner(lock) !== owner) return;
  deleteLock(lock);
}
