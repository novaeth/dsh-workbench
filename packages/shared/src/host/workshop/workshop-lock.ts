import { randomUUID } from 'node:crypto';
import { statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeTextFile } from '../runtime/fs/fs-write.js';
import { claimLockDir, lockDirStaleOf, lockFieldOf, removeLockDir } from '../runtime/dir-lock.js';
import { recordOf } from '../../contract/guards.js';
import { readJsonValue } from '../runtime/fs/read-json.js';
import { outcomeOf } from './workshop-util.js';
import { systemTimers, type IntervalTimerFns } from '../../lib/timers.js';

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
  const parsed = recordOf(readJsonValue(lock));
  const pid = parsed?.['pid'];
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  const alive = processAliveOutcomeOf(pid);
  return alive.ok || alive.code === 'EPERM';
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
    const owner = `${process.pid}-${randomUUID()}`;
    const claimed = claimLockDir(runtime.paths.syncLock, { target: `${targetVersion}\n`, owner: `${owner}\n`, heartbeat: '' }, write);
    if (claimed === 'acquired') return { kind: 'acquired', owner };
    if (claimed === 'unwritable') return { kind: 'unwritable', owner: '' };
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
    if (lockDirStaleOf(runtime.paths.syncLock, LOCK_STALE_MS, runtime.now())) {
      runtime.log(`→ 自愈锁超过 ${LOCK_STALE_MINUTES} 分钟没有进度（心跳也没动过），当持锁者已崩，清掉重抢`);
      removeLockDir(runtime.paths.syncLock);
      attempt += 1;
      continue;
    }
    const held = lockFieldOf(runtime.paths.syncLock, 'target');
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

export function startHeartbeat(
  lock: string,
  owner: string,
  timers: IntervalTimerFns = systemTimers,
): unknown {
  const timer = timers.setInterval(() => {
    if (lockFieldOf(lock, 'owner') !== owner) {
      timers.clearInterval(timer);
      return;
    }
    if (!outcomeOf(() => writeTextFile(join(lock, 'heartbeat'), '')).ok) timers.clearInterval(timer);
  }, HEARTBEAT_MS);
  timers.unref?.(timer);
  return timer;
}

export function releaseLock(lock: string, owner: string): void {
  if (owner === '' || lockFieldOf(lock, 'owner') !== owner) return;
  removeLockDir(lock);
}
