import { describe, expect, it } from 'vitest';
import { createPanelBoardStore } from '../../market/shared/panel-board-store';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const response = (units: unknown[], extra: Record<string, unknown> = {}) => ({
  ok: true,
  units,
  plugins: [],
  defaults: [],
  own: false,
  changed: {},
  ...extra,
});

function storeOf(reads: Promise<{ [key: string]: unknown; ok: boolean }>[]) {
  let factListener: (() => void) | undefined;
  const subscriptions: (() => void)[] = [];
  let index = 0;
  const store = createPanelBoardStore({
    read: () => reads[Math.min(index++, reads.length - 1)]!, 
    subscribeFact: (listener) => {
      factListener = listener;
      return () => {
        subscriptions.push(listener);
      };
    },
  });
  return { store, fireFact: () => factListener?.(), unsubscribed: () => subscriptions.length };
}

describe('panel-board-store：读取生命周期', () => {
  it('读到名单 → snapshot 给出 board；事实变化重新读', async () => {
    const first = deferred<Record<string, unknown>>();
    const second = deferred<Record<string, unknown>>();
    const { store, fireFact } = storeOf([
      first.promise as never,
      second.promise as never,
    ]);
    store.sync({ refreshToken: 0, workspace: '/w', active: true });
    first.resolve(response([{ id: 'a', titleKey: 'a', shown: true, source: 'default', hasCard: true }]));
    await Promise.resolve();
    expect(store.getSnapshot().board?.units).toHaveLength(1);
    expect(store.getSnapshot().failed).toBe(false);

    fireFact();
    await Promise.resolve();
    second.resolve(response([{ id: 'b', titleKey: 'b', shown: true, source: 'default', hasCard: true }]));
    await Promise.resolve();
    expect(store.getSnapshot().board?.units[0]).toMatchObject({ id: 'b' });
    store.dispose();
  });

  it('换工作区立即丢名单，在飞的旧读数回来也不覆盖', async () => {
    const oldRead = deferred<Record<string, unknown>>();
    const newRead = deferred<Record<string, unknown>>();
    const { store } = storeOf([oldRead.promise as never, newRead.promise as never]);
    store.sync({ refreshToken: 0, workspace: '/a', active: true });
    oldRead.resolve(response([{ id: 'old', titleKey: 'old', shown: true, source: 'default', hasCard: true }]));
    await Promise.resolve();
    expect(store.getSnapshot().board?.units[0]).toMatchObject({ id: 'old' });
    store.sync({ refreshToken: 0, workspace: '/b', active: true });
    expect(store.getSnapshot().board).toBeNull();
    newRead.resolve(response([{ id: 'new', titleKey: 'new', shown: true, source: 'default', hasCard: true }]));
    await Promise.resolve();
    expect(store.getSnapshot().board?.units[0]).toMatchObject({ id: 'new' });
    store.dispose();
  });

  it('失败保留旧名单并标 stale；没有旧名单时给 detail / code', async () => {
    const first = deferred<{ ok: boolean; error?: { message: string; code?: string } }>();
    const failed = Promise.resolve({ ok: false, error: { message: 'EACCES', code: 'EACCES' } });
    const { store } = storeOf([first.promise as never, failed as never, failed as never]);
    store.sync({ refreshToken: 0, workspace: '/a', active: true });
    first.resolve(response([{ id: 'a', titleKey: 'a', shown: true, source: 'default', hasCard: true }]));
    await Promise.resolve();
    store.sync({ refreshToken: 1, workspace: '/a', active: true });
    await Promise.resolve();
    expect(store.getSnapshot()).toMatchObject({ failed: false, stale: true });
    expect(store.getSnapshot().board).not.toBeNull();

    store.sync({ refreshToken: 0, workspace: '/b', active: true });
    await Promise.resolve();
    expect(store.getSnapshot()).toMatchObject({ failed: true, detail: 'EACCES', code: 'EACCES', stale: false });
    expect(store.getSnapshot().board).toBeNull();
    store.dispose();
  });

  it('inactive 隐藏并取消在飞；dispose 退订事实', async () => {
    const inFlight = deferred<Record<string, unknown>>();
    const { store, unsubscribed } = storeOf([inFlight.promise as never]);
    store.sync({ refreshToken: 0, workspace: '/a', active: true });
    store.sync({ refreshToken: 0, workspace: '/a', active: false });
    expect(store.getSnapshot().board).toBeNull();
    inFlight.resolve(response([{ id: 'a', titleKey: 'a', shown: true, source: 'default', hasCard: true }]));
    await Promise.resolve();
    expect(store.getSnapshot().board).toBeNull();
    expect(unsubscribed()).toBe(0);
    store.dispose();
    expect(unsubscribed()).toBe(1);
  });
});
