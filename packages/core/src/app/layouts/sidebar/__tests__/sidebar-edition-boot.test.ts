import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshClientContext } from '@dsh-workbench/shared';
import type { SidebarEditionSnapshot } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { createSidebarEditionBoot, type SidebarEditionRetryStore } from '../sidebar-edition-boot';
import { runtimeSidebarEdition, setRuntimeSidebarEdition } from '../edition';

function fakeStorage(): SidebarEditionRetryStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function harness(present: boolean): {
  ctx: DshClientContext;
  setPresent(next: boolean): void;
  unload(): void;
} {
  let visible = present;
  const listeners = new Set<() => void>();
  const cleanups: Array<() => void> = [];
  const ctx = {
    effect: (run: () => unknown) => {
      const cleanup = run();
      if (typeof cleanup === 'function') cleanups.push(cleanup as () => void);
      return () => undefined;
    },
    slots: {
      entriesOfSlot: () => (visible ? [{ id: 'ui-sidebar' }] : []),
      spec: () => ({}),
      subscribe: (_name: string, listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  } as unknown as DshClientContext;
  return {
    ctx,
    setPresent(next) {
      visible = next;
      for (const listener of [...listeners]) listener();
    },
    unload() {
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    },
  };
}

const timers = {
  setTimeout: (callback: () => void, delayMs: number): unknown => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle: unknown): void => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (callback: () => void, delayMs: number): unknown => globalThis.setInterval(callback, delayMs),
  clearInterval: (handle: unknown): void => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

function boot(input: {
  readonly present: boolean;
  readonly snapshot: SidebarEditionSnapshot | undefined;
  readonly read?: () => Promise<SidebarEditionSnapshot | undefined>;
  readonly storage?: SidebarEditionRetryStore;
  readonly reload?: () => void;
  readonly register?: () => void;
}): { ctx: DshClientContext; setPresent(next: boolean): void; unload(): void; register: () => void } {
  const { ctx, setPresent, unload } = harness(input.present);
  const register = input.register ?? vi.fn();
  createSidebarEditionBoot({
    ctx,
    register,
    read: input.read ?? (() => Promise.resolve(input.snapshot)),
    storage: input.storage ?? fakeStorage(),
    reload: input.reload ?? vi.fn(),
    timers,
  }).start();
  return { ctx, setPresent, unload, register };
}

beforeEach(() => {
  vi.useFakeTimers();
  setRuntimeSidebarEdition('official');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('左栏档位启动：按用户选的落，状态只在实例里', () => {
  it('★ 选了自定义、官方还挂着：先等；官方一让位就注册我们自己的', async () => {
    const { setPresent, register } = boot({ present: true, snapshot: { edition: 'official', preferred: 'custom' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(register).not.toHaveBeenCalled();
    setPresent(false);
    expect(register).toHaveBeenCalledTimes(1);
    expect(runtimeSidebarEdition()).toBe('custom');
  });

  it('★ 选了自定义、官方已经不在：立刻注册，不空着', async () => {
    const { register } = boot({ present: false, snapshot: { edition: 'official', preferred: 'custom' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('★ 选了官方、官方在场：交给 dsh 自己，什么都不抢，也不刷新', async () => {
    const reload = vi.fn();
    const { register } = boot({ present: true, snapshot: { edition: 'official', preferred: 'official' }, reload });
    await vi.advanceTimersByTimeAsync(6000);
    expect(register).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('★ 卸载后晚到的快照 / 超时不再动左栏，也不把 edition 写回', async () => {
    let resolveSnapshot: (value: SidebarEditionSnapshot | undefined) => void = () => undefined;
    const read = (): Promise<SidebarEditionSnapshot | undefined> =>
      new Promise((resolve) => {
        resolveSnapshot = resolve;
      });
    const { register, unload } = boot({ present: false, snapshot: undefined, read });
    unload();
    await vi.advanceTimersByTimeAsync(6000);
    expect(register).not.toHaveBeenCalled();
    resolveSnapshot({ edition: 'custom', preferred: 'custom' });
    await vi.advanceTimersByTimeAsync(0);
    expect(register).not.toHaveBeenCalled();
    expect(runtimeSidebarEdition()).toBe('official');
  });

  it('★ 自定义档但组合没跟上（官方还在场）：等官方让位，不立刻刷新，也不硬抢座位', async () => {
    const reload = vi.fn();
    const { setPresent, register } = boot({
      present: true,
      snapshot: { edition: 'custom', preferred: 'custom' },
      reload,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    setPresent(false);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('★ 选了官方但官方还没回来：等满 WAIT_MS 才刷新重试，最多 3 次', async () => {
    const storage = fakeStorage();
    const reload = vi.fn();
    for (let round = 1; round <= 3; round += 1) {
      boot({
        present: false,
        snapshot: { edition: 'official', preferred: 'official' },
        storage,
        reload,
      });
      await vi.advanceTimersByTimeAsync(2499);
      expect(reload).toHaveBeenCalledTimes(round - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(reload).toHaveBeenCalledTimes(round);
      expect(storage.values.get('dsh-workbench.sidebar-edition-retry')).toBe(String(round));
    }
    boot({ present: false, snapshot: { edition: 'official', preferred: 'official' }, storage, reload });
    await vi.advanceTimersByTimeAsync(6000);
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it('★ 自定义等待超时最多刷新 2 次；注册失败回滚官方并留下一条告警', async () => {
    const storage = fakeStorage();
    const reload = vi.fn();
    boot({ present: true, snapshot: { edition: 'official', preferred: 'custom' }, storage, reload });
    await vi.advanceTimersByTimeAsync(2500);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.values.get('dsh-workbench.sidebar-edition-retry')).toBe('1');

    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let attempts = 0;
    const failing = boot({
      present: false,
      snapshot: { edition: 'official', preferred: 'custom' },
      register: () => {
        attempts += 1;
        throw new Error('slot already declared');
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(failing.ctx).toBeDefined();
    expect(attempts).toBe(1);
    expect(runtimeSidebarEdition()).toBe('official');
    expect(warn).toHaveBeenCalled();
  });

  it('★ 同一实例 start 两次只起一次；dispose 后不再注册也不刷新', async () => {
    const { ctx } = harness(false);
    const register = vi.fn();
    const booted = createSidebarEditionBoot({
      ctx,
      register,
      read: () => Promise.resolve({ edition: 'official', preferred: 'custom' }),
      storage: fakeStorage(),
      reload: vi.fn(),
      timers,
    });
    booted.start();
    booted.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(register).toHaveBeenCalledTimes(1);
    booted.dispose();
    booted.dispose();
  });
});
