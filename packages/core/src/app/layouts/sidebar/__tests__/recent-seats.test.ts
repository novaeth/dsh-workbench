import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecentSeatsSnapshot } from '@dsh-workbench/shared/contract/protocol/recent-seats';
import { createRecentSeatsClientStore } from '../recent/recent-seats';

function snapshot(
  order: readonly string[],
  epoch = 'e1',
  rows: RecentSeatsSnapshot['rows'] = {},
): RecentSeatsSnapshot {
  return { epoch, order, rows, engaged: [] };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function world(reads: readonly (RecentSeatsSnapshot | undefined | Promise<RecentSeatsSnapshot | undefined>)[] = []) {
  const queue = [...reads];
  let readCalls = 0;
  let factListener: (() => void) | null = null;
  let factStops = 0;
  const store = createRecentSeatsClientStore({
    read: async () => {
      readCalls += 1;
      const next = queue.shift();
      return next === undefined ? undefined : await next;
    },
    subscribeFact: (listener) => {
      factListener = listener;
      return () => {
        factListener = null;
        factStops += 1;
      };
    },
  });
  return {
    store,
    readCalls: () => readCalls,
    factStops: () => factStops,
    fireFact: () => factListener?.(),
    listening: () => factListener !== null,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('最近分组的宿主顺序读取（客户端只读投影）', () => {
  it('★ 订阅时读一次宿主快照并订阅事实；相同快照不重复通知', async () => {
    const reads = [snapshot(['b', 'a']), snapshot(['b', 'a'])];
    const w = world(reads);
    let notified = 0;
    const unsubscribe = w.store.subscribe(() => {
      notified += 1;
    });
    await settle();
    expect(w.readCalls()).toBe(1);
    expect(w.listening()).toBe(true);
    expect(w.store.getSnapshot()).toEqual({ order: ['b', 'a'], rows: {}, engaged: new Set(), epoch: 'e1', loaded: true });
    expect(w.store.orderSnapshot()).toBe(w.store.getSnapshot().order);
    expect(notified).toBe(1);

    w.fireFact();
    await settle();
    expect(w.readCalls()).toBe(2);
    expect(notified).toBe(1);
    unsubscribe();
  });

  it('★ 事实到达时重读并换成新顺序；epoch 变化也更新', async () => {
    const w = world([snapshot(['b', 'a']), snapshot(['c', 'b', 'a']), snapshot(['c', 'b', 'a'], 'e2')]);
    let notified = 0;
    const unsubscribe = w.store.subscribe(() => {
      notified += 1;
    });
    await settle();
    w.fireFact();
    await settle();
    expect(w.store.getSnapshot()).toEqual({ order: ['c', 'b', 'a'], rows: {}, engaged: new Set(), epoch: 'e1', loaded: true });
    expect(notified).toBe(2);
    w.fireFact();
    await settle();
    expect(w.store.getSnapshot()).toEqual({ order: ['c', 'b', 'a'], rows: {}, engaged: new Set(), epoch: 'e2', loaded: true });
    expect(notified).toBe(3);
    unsubscribe();
  });

  it('★ 顺序没变但行归属元数据变了，也更新快照并通知', async () => {
    const first = snapshot(['b', 'a'], 'e1', {
      a: { workspaceId: 'w1', workspace: '甲' },
      b: { workspaceId: 'w1', workspace: '甲' },
    });
    const second = snapshot(['b', 'a'], 'e1', {
      a: { workspaceId: 'w1', workspace: '甲' },
      b: { workspaceId: 'w2', workspace: '乙' },
    });
    const w = world([first, second]);
    let notified = 0;
    const unsubscribe = w.store.subscribe(() => {
      notified += 1;
    });
    await settle();
    w.fireFact();
    await settle();
    expect(notified).toBe(2);
    expect(w.store.getSnapshot().rows).toEqual({
      a: { workspaceId: 'w1', workspace: '甲' },
      b: { workspaceId: 'w2', workspace: '乙' },
    });
    unsubscribe();
  });

  it('★ 过期的在途读取不覆盖较新的快照', async () => {
    const first = deferred<RecentSeatsSnapshot | undefined>();
    const second = deferred<RecentSeatsSnapshot | undefined>();
    const w = world([first.promise, second.promise]);
    const unsubscribe = w.store.subscribe(() => {});
    w.fireFact();
    second.resolve(snapshot(['new']));
    await settle();
    expect(w.store.orderSnapshot()).toEqual(['new']);
    first.resolve(snapshot(['stale']));
    await settle();
    expect(w.store.orderSnapshot()).toEqual(['new']);
    unsubscribe();
  });

  it('★ 较早请求先返回也不会挡住较新请求的结果', async () => {
    const first = deferred<RecentSeatsSnapshot | undefined>();
    const second = deferred<RecentSeatsSnapshot | undefined>();
    const w = world([first.promise, second.promise]);
    const unsubscribe = w.store.subscribe(() => {});
    w.fireFact();
    first.resolve(snapshot(['old']));
    await settle();
    expect(w.store.orderSnapshot()).toEqual([]);
    second.resolve(snapshot(['new']));
    await settle();
    expect(w.store.orderSnapshot()).toEqual(['new']);
    unsubscribe();
  });

  it('★ 最后一个订阅者离开就退订事实；重新订阅再读一次并拿到新顺序', async () => {
    const w = world([snapshot(['b', 'a']), snapshot(['c', 'b', 'a'])]);
    const first = w.store.subscribe(() => {});
    const second = w.store.subscribe(() => {});
    await settle();
    first();
    expect(w.factStops()).toBe(0);
    expect(w.listening()).toBe(true);
    second();
    expect(w.factStops()).toBe(1);
    expect(w.listening()).toBe(false);
    expect(w.store.orderSnapshot()).toEqual(['b', 'a']);

    const again = w.store.subscribe(() => {});
    await settle();
    expect(w.readCalls()).toBe(2);
    expect(w.listening()).toBe(true);
    expect(w.store.orderSnapshot()).toEqual(['c', 'b', 'a']);
    again();
  });

  it('★ 读取失败沿用旧顺序并按间隔重试；退订后不再重试', async () => {
    vi.useFakeTimers();
    const w = world([undefined, snapshot(['b', 'a'])]);
    const unsubscribe = w.store.subscribe(() => {});
    await settle();
    expect(w.readCalls()).toBe(1);
    expect(w.store.getSnapshot().loaded).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    expect(w.readCalls()).toBe(2);
    expect(w.store.orderSnapshot()).toEqual(['b', 'a']);
    unsubscribe();

    const failing = world([undefined]);
    const stop = failing.store.subscribe(() => {});
    await settle();
    stop();
    await vi.advanceTimersByTimeAsync(4000);
    await settle();
    expect(failing.readCalls()).toBe(1);
  });
});
