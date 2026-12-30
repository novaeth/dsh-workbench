import { describe, expect, it, vi } from 'vitest';
import type { PreflightSnapshot } from '@dsh-workbench/shared/host-internal/supply';
import {
  createPreflightSession,
  PREFLIGHT_POLL_MS,
  type PreflightSessionTimers,
} from '../preflight-session';

const SNAPSHOT: PreflightSnapshot = { phase: 'checking', steps: [], at: 1 };

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 0;
  const timers: PreflightSessionTimers = {
    setTimeout(fn, ms) {
      next += 1;
      pending.set(next, { fn, ms });
      return next;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    pending,
    fire() {
      const first = [...pending.entries()][0];
      if (first === undefined) throw new Error('no timer');
      pending.delete(first[0]);
      first[1].fn();
    },
  };
}

function response<T>(value: T, ok = true) {
  return ok ? { ok: true as const, ...value } : { ok: false as const, error: { message: String(value) } };
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('preflight-session：轮询 / 重试 / 唤醒状态机', () => {
  it('start 立刻请求一次；wait 排 400ms 下一次；close 回调后不再排', async () => {
    const timers = fakeTimers();
    const calls: { route: string; query: unknown }[] = [];
    let action: 'wait' | 'close' | 'hold' = 'wait';
    const closed: number[] = [];
    const session = createPreflightSession({
      request: (async (route: string, query?: Record<string, unknown>) => {
        calls.push({ route, query });
        return response(SNAPSHOT);
      }) as never,
      timers: timers.timers,
      onSnapshot: () => action,
      onClose: () => closed.push(1),
    });
    session.start();
    await flush();
    expect(calls).toHaveLength(1);
    expect(timers.pending.values().next().value).toMatchObject({ ms: PREFLIGHT_POLL_MS });
    action = 'close';
    timers.fire();
    await flush();
    expect(calls).toHaveLength(2);
    expect(closed).toEqual([1]);
    expect(timers.pending.size).toBe(0);
    session.stop();
  });

  it('请求失败第一次给降级快照；retryNow 记次数并按重试目标 only / hard 走 forcePlan', async () => {
    const timers = fakeTimers();
    const queries: unknown[] = [];
    const snapshots: PreflightSnapshot[] = [];
    let fail = true;
    const session = createPreflightSession({
      request: (async (_route: string, query?: Record<string, unknown>) => {
        queries.push(query);
        if (fail) return response('offline', false);
        session.rememberRetryTarget('toolchain');
        return response(SNAPSHOT);
      }) as never,
      timers: timers.timers,
      onSnapshot: (snapshot) => {
        snapshots.push(snapshot);
        return 'wait';
      },
      onClose: () => undefined,
    });
    session.start();
    await flush();
    expect(snapshots[0]).toMatchObject({ phase: 'failed', steps: [{ id: 'bridge', status: 'failed' }] });
    expect(timers.pending.size).toBe(1);
    fail = false;
    session.retryNow();
    expect(session.retried).toBe(1);
    expect(queries[1]).toEqual({ hard: 1 });
    await flush();
    expect(queries[2]).toBeUndefined();
    session.retryNow();
    await flush();
    expect(queries[2]).toEqual({ only: 'toolchain' });
    expect(session.retried).toBe(2);
    session.stop();
  });

  it('唤醒 connected 会重新拉 preflight；其他回执原样归类；扩展打开只看 browser-open', async () => {
    const timers = fakeTimers();
    const routes: string[] = [];
    let wake: { status: string } = { status: 'connected' };
    let snapshotAction: 'wait' | 'hold' = 'hold';
    const session = createPreflightSession({
      request: (async (route: string, query?: Record<string, unknown>) => {
        routes.push(`${route}:${JSON.stringify(query ?? {})}`);
        if (route === 'wake-browser') return response(wake);
        return response(SNAPSHOT);
      }) as never,
      timers: timers.timers,
      onSnapshot: () => snapshotAction,
      onClose: () => undefined,
    });
    session.start();
    await flush();
    expect(await session.wakeBrowserNow()).toBe('connected');
    await flush();
    expect(routes.filter((one) => one.startsWith('preflight'))).toHaveLength(2);
    wake = { status: 'no-browser' };
    expect(await session.wakeBrowserNow()).toBe('no-browser');
    wake = { status: 'browser-open' };
    expect(await session.openExtensionsNow()).toBe('opened');
    wake = { status: 'not-connected' };
    expect(await session.wakeBrowserNow()).toBe('failed');
    expect(await session.openExtensionsNow()).toBe('failed');
    snapshotAction = 'hold';
    session.stop();
  });

  it('请求返回 null（发送失败）时静默降级，不叫 warn', async () => {
    const timers = fakeTimers();
    const snapshots: PreflightSnapshot[] = [];
    const warn = vi.fn();
    const session = createPreflightSession({
      request: (async () => null) as never,
      timers: timers.timers,
      onSnapshot: (snapshot) => {
        snapshots.push(snapshot);
        return 'wait';
      },
      onClose: () => undefined,
      warn,
    });
    session.start();
    await flush();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({ phase: 'failed', steps: [{ id: 'bridge', status: 'failed' }] });
    expect(warn).not.toHaveBeenCalled();
    session.stop();
  });

  it('retryNow 不清掉待触发的轮询定时器：旧定时器与新请求并行', async () => {
    const timers = fakeTimers();
    const calls: unknown[] = [];
    const session = createPreflightSession({
      request: (async (_route: string, query?: Record<string, unknown>) => {
        calls.push(query);
        return response(SNAPSHOT);
      }) as never,
      timers: timers.timers,
      onSnapshot: () => 'wait',
      onClose: () => undefined,
    });
    session.start();
    await flush();
    expect(calls).toHaveLength(1);
    expect(timers.pending.size).toBe(1);
    session.retryNow();
    await flush();
    expect(calls).toHaveLength(2);
    expect(timers.pending.size).toBe(2);
    timers.fire();
    await flush();
    expect(calls).toHaveLength(3);
    expect(timers.pending.size).toBe(2);
    session.stop();
  });

  it('wakeBrowserNow connected 不清掉待触发的轮询定时器', async () => {
    const timers = fakeTimers();
    let snapshotCount = 0;
    const session = createPreflightSession({
      request: (async (route: string) => {
        if (route === 'wake-browser') return response({ status: 'connected' });
        snapshotCount += 1;
        return response(SNAPSHOT);
      }) as never,
      timers: timers.timers,
      onSnapshot: () => 'wait',
      onClose: () => undefined,
    });
    session.start();
    await flush();
    expect(snapshotCount).toBe(1);
    expect(timers.pending.size).toBe(1);
    expect(await session.wakeBrowserNow()).toBe('connected');
    await flush();
    expect(snapshotCount).toBe(2);
    expect(timers.pending.size).toBe(2);
    session.stop();
  });
});
