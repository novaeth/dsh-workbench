import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  claimLockDir,
  discardLockDir,
  isLockContention,
  lockDirStaleOf,
  lockFieldOf,
  reclaimEmptyLockDir,
  withDirLock,
  withDirLockSync,
} from '../dir-lock.js';

const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-dir-lock-'));
  roots.push(root);
  return root;
}

function tempTarget(): string {
  return join(tempRoot(), 'target');
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('withDirLock', () => {
  it('两个异步持锁者串行，skipIfBusy 当场让路', async () => {
    const dir = tempTarget();
    const order: string[] = [];
    let releaseFirst: (() => void) | undefined;
    let entered: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const first = withDirLock(dir, async () => {
      order.push('a-in');
      entered?.();
      await gate;
      order.push('a-out');
      return 'a';
    });
    await inside;
    const second = withDirLock(
      dir,
      async () => {
        order.push('b-in');
        order.push('b-out');
        return 'b';
      },
      { waitMs: 1_000, pollMs: 10 },
    );
    await expect(withDirLock(dir, async () => 'skip', { waitMs: 0, skipIfBusy: true })).resolves.toBeUndefined();
    releaseFirst?.();
    await expect(Promise.all([first, second])).resolves.toEqual(['a', 'b']);
    expect(order).toEqual(['a-in', 'a-out', 'b-in', 'b-out']);
    expect(existsSync(`${dir}.lock`)).toBe(false);
  });

  it('等不到锁就抛错，不假装跑过', async () => {
    const dir = tempTarget();
    let release: (() => void) | undefined;
    let entered: (() => void) | undefined;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = withDirLock(dir, () => {
      entered?.();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    await inside;
    await expect(withDirLock(dir, async () => '不该跑到', { waitMs: 10, pollMs: 5 })).rejects.toThrow();
    release?.();
    await held;
  });
});

describe('withDirLockSync', () => {
  it('写锁、执行、放锁', () => {
    const dir = tempTarget();
    expect(withDirLockSync(dir, () => 'ok')).toBe('ok');
    expect(existsSync(`${dir}.lock`)).toBe(false);
  });

  it('锁被占着：skipIfBusy 返回 undefined，等不到就抛错', () => {
    const dir = tempTarget();
    const lockPath = `${dir}.lock`;
    mkdirSync(dir, { recursive: true });
    mkdirSync(lockPath, { recursive: true });
    expect(withDirLockSync(dir, () => 'skip', { skipIfBusy: true })).toBeUndefined();
    expect(() => withDirLockSync(dir, () => '不该跑到', { waitMs: 15, pollMs: 5 })).toThrow();
    rmSync(lockPath, { recursive: true, force: true });
    expect(withDirLockSync(dir, () => 'ok')).toBe('ok');
  });

  it('reclaim 清掉弃锁后重试拿到', () => {
    const dir = tempTarget();
    const lockPath = `${dir}.lock`;
    mkdirSync(dir, { recursive: true });
    mkdirSync(lockPath, { recursive: true });
    let reclaimed = 0;
    const value = withDirLockSync(dir, () => 'ok', {
      skipIfBusy: true,
      reclaim: (path) => {
        reclaimed += 1;
        rmSync(path, { recursive: true, force: true });
        return true;
      },
    });
    expect(value).toBe('ok');
    expect(reclaimed).toBe(1);
  });
});

describe('锁目录记录', () => {
  it('claim 区分拿到 / 已存在 / 写不进', () => {
    const root = tempRoot();
    const dir = join(root, 'lock');
    expect(claimLockDir(dir, { target: '1.2.3\n', owner: 'me\n', heartbeat: '' })).toBe('acquired');
    expect(lockFieldOf(dir, 'target')).toBe('1.2.3');
    expect(lockFieldOf(dir, 'owner')).toBe('me');
    expect(lockFieldOf(dir, 'missing')).toBe('');
    expect(claimLockDir(dir, { owner: 'other\n' })).toBe('exists');
    expect(claimLockDir(join(root, 'none', 'deep'), { owner: 'x' })).toBe('unwritable');
  });

  it('写字段失败时清掉自己写的锁，不删别人的', () => {
    const root = tempRoot();
    const mine = join(root, 'mine');
    expect(
      claimLockDir(mine, { target: 't\n', owner: 'me\n', heartbeat: '' }, (path, text) => {
        if (path.endsWith('heartbeat')) throw new Error('假的写失败');
        writeFileSync(path, text, 'utf8');
      }),
    ).toBe('unwritable');
    expect(existsSync(mine)).toBe(false);

    const theirs = join(root, 'theirs');
    expect(
      claimLockDir(theirs, { target: 't\n', owner: 'me\n', heartbeat: '' }, (path, text) => {
        if (path.endsWith('heartbeat')) {
          writeFileSync(join(theirs, 'owner'), 'someone-else\n', 'utf8');
          throw new Error('假的写失败');
        }
        writeFileSync(path, text, 'utf8');
      }),
    ).toBe('unwritable');
    expect(lockFieldOf(theirs, 'owner')).toBe('someone-else');
  });

  it('discard 只删自己的锁，remove 清整棵目录', () => {
    const root = tempRoot();
    const dir = join(root, 'lock');
    mkdirSync(dir);
    writeFileSync(join(dir, 'owner'), 'me\n', 'utf8');
    discardLockDir(dir, 'other');
    expect(existsSync(dir)).toBe(true);
    discardLockDir(dir, 'me');
    expect(existsSync(dir)).toBe(false);
  });

  it('陈旧按心跳或锁目录 mtime 算', () => {
    const dir = join(tempRoot(), 'lock');
    mkdirSync(dir);
    const heartbeat = join(dir, 'heartbeat');
    writeFileSync(heartbeat, '', 'utf8');
    const old = new Date(Date.now() - 10_000);
    utimesSync(heartbeat, old, old);
    expect(lockDirStaleOf(dir, 5_000, Date.now())).toBe(true);
    const fresh = new Date();
    utimesSync(heartbeat, fresh, fresh);
    expect(lockDirStaleOf(dir, 5_000, Date.now())).toBe(false);
    rmSync(heartbeat);
    utimesSync(dir, old, old);
    expect(lockDirStaleOf(dir, 5_000, Date.now())).toBe(true);
    expect(lockDirStaleOf(join(dir, 'missing'), 5_000, Date.now())).toBe(false);
  });

  it('reclaimEmptyLockDir 只回收够老的空目录', () => {
    const root = tempRoot();
    const dir = join(root, 'lock.d');
    mkdirSync(dir);
    const old = new Date(Date.now() - 10_000);
    utimesSync(dir, old, old);
    expect(reclaimEmptyLockDir(dir, 5_000, Date.now() - 6_000)).toBe(false);
    writeFileSync(join(dir, 'occupied'), '');
    utimesSync(dir, old, old);
    expect(reclaimEmptyLockDir(dir, 5_000, Date.now())).toBe(false);
    rmSync(join(dir, 'occupied'));
    utimesSync(dir, old, old);
    expect(reclaimEmptyLockDir(dir, 5_000, Date.now())).toBe(true);
    expect(existsSync(dir)).toBe(false);
    writeFileSync(join(root, 'plain'), '');
    expect(reclaimEmptyLockDir(join(root, 'plain'), 5_000, Date.now())).toBe(false);
    expect(reclaimEmptyLockDir(join(root, 'missing'), 5_000, Date.now())).toBe(false);
  });

  it('争用判断认 ELOCKED 与锁在时的 EPERM/EEXIST', () => {
    expect(isLockContention(Object.assign(new Error('locked'), { code: 'ELOCKED' }), false)).toBe(true);
    expect(isLockContention(Object.assign(new Error('eperm'), { code: 'EPERM' }), true)).toBe(true);
    expect(isLockContention(Object.assign(new Error('eperm'), { code: 'EPERM' }), false)).toBe(false);
    expect(isLockContention(new Error('other'), true)).toBe(false);
    expect(isLockContention(null, true)).toBe(false);
  });
});
