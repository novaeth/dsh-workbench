import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import { createResourceStore } from '../resource-store';

interface Payload {
  readonly text: string;
}

function ok(value: string): ApiResponse<Payload> {
  return { ok: true, text: value };
}

function failure(): ApiResponse<Payload> {
  return { ok: false, error: { code: 'network', message: '断线' } };
}

async function settle(): Promise<void> {
  for (let round = 0; round < 6; round += 1) await Promise.resolve();
}

interface Pending {
  resolve: (value: ApiResponse<Payload>) => void;
  signal: AbortSignal;
}

function harness(options: { timeoutMs?: number; retry?: { maxAttempts?: number; retryMs: number }; sameValue?: (a: Payload, b: Payload) => boolean } = {}) {
  const pending: Pending[] = [];
  let facts: (() => void) | null = null;
  let stops = 0;
  const store = createResourceStore<Payload>({
    read: (signal) => new Promise((resolve, reject) => {
      pending.push({ resolve, signal });
      signal.addEventListener('abort', () => reject(new Error('The operation was aborted')));
    }),
    subscribeFact: (listener) => {
      facts = listener;
      return () => {
        facts = null;
        stops += 1;
      };
    },
    ...options,
  });
  return {
    store,
    pending,
    fireFact: () => facts?.(),
    stops: () => stops,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createResourceStore 的读取状态机', () => {
  it('★ 重取时 loading 保留旧值，失败合并错误并标 stale，再成功清掉错误', async () => {
    const w = harness();
    let notified = 0;
    const stop = w.store.subscribe(() => {
      notified += 1;
    });
    await settle();
    expect(w.store.getSnapshot()).toEqual({ phase: 'loading' });

    w.pending[0]?.resolve(ok('a'));
    await settle();
    expect(w.store.getSnapshot()).toMatchObject({ phase: 'ready', value: { text: 'a' } });
    const readyAt = w.store.getSnapshot().at;

    void w.store.refresh();
    expect(w.store.getSnapshot()).toMatchObject({ phase: 'loading', value: { text: 'a' }, at: readyAt });

    w.pending[1]?.resolve(failure());
    await settle();
    expect(w.store.getSnapshot()).toMatchObject({
      phase: 'error',
      value: { text: 'a' },
      at: readyAt,
      stale: true,
      error: { code: 'network', message: '断线' },
    });

    void w.store.refresh();
    expect(w.store.getSnapshot()).toMatchObject({
      phase: 'loading',
      value: { text: 'a' },
      at: readyAt,
      stale: true,
      error: { code: 'network', message: '断线' },
    });
    w.pending[2]?.resolve(ok('b'));
    await settle();
    expect(w.store.getSnapshot()).toMatchObject({ phase: 'ready', value: { text: 'b' }, at: expect.any(Number) });
    expect(w.store.getSnapshot().error).toBeUndefined();
    expect(notified).toBeGreaterThan(0);
    stop();
  });

  it('★ 在飞时再刷新只排队一次，落地后补读一轮', async () => {
    const w = harness();
    const stop = w.store.subscribe(() => undefined);
    await settle();
    expect(w.pending).toHaveLength(1);

    w.fireFact();
    w.fireFact();
    await settle();
    expect(w.pending).toHaveLength(1);

    w.pending[0]?.resolve(ok('first'));
    await settle();
    expect(w.pending).toHaveLength(2);
    w.pending[1]?.resolve(ok('second'));
    await settle();
    expect(w.store.getSnapshot()).toMatchObject({ phase: 'ready', value: { text: 'second' } });
    stop();
    expect(w.stops()).toBe(1);
  });

  it('★ 超时中止在飞读并记 timeout，按策略重试；退订清掉等待中的重试', async () => {
    vi.useFakeTimers();
    const w = harness({ timeoutMs: 100, retry: { maxAttempts: 2, retryMs: 50 } });
    const stop = w.store.subscribe(() => undefined);
    await settle();
    expect(w.pending).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(100);
    expect(w.pending[0]?.signal.aborted).toBe(true);
    await settle();
    expect(w.store.getSnapshot()).toMatchObject({ phase: 'error', error: { code: 'timeout' } });

    await vi.advanceTimersByTimeAsync(50);
    expect(w.pending).toHaveLength(2);
    w.pending[1]?.resolve(ok('late'));
    await settle();
    await vi.advanceTimersByTimeAsync(200);
    expect(w.pending).toHaveLength(2);
    stop();
  });

  it('★ 空结果不落状态但排重试；sameValue 命中时不改状态也不通知', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const reads: (ApiResponse<Payload> | undefined)[] = [undefined, ok('same'), ok('same')];
    const store = createResourceStore<Payload>({
      read: async () => {
        calls += 1;
        return reads.shift();
      },
      subscribeFact: () => () => undefined,
      retry: { maxAttempts: 2, retryMs: 30 },
      loading: false,
      sameValue: (previous, next) => previous.text === next.text,
    });
    let notified = 0;
    const stop = store.subscribe(() => {
      notified += 1;
    });
    await settle();
    expect(calls).toBe(1);
    expect(store.getSnapshot()).toEqual({ phase: 'loading' });
    expect(notified).toBe(0);

    await vi.advanceTimersByTimeAsync(30);
    await settle();
    expect(calls).toBe(2);
    expect(store.getSnapshot()).toMatchObject({ phase: 'ready', value: { text: 'same' } });
    expect(notified).toBe(1);

    await store.refresh();
    expect(calls).toBe(3);
    expect(notified).toBe(1);
    stop();
  });
});
