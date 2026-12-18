import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshClientContext } from '@dsh-workbench/shared';
import type { SidebarEditionSnapshot } from '@/kernel/contract/sidebar-edition';

vi.mock('@/shared/hooks/runtime/sidebar-edition', () => ({ readSidebarEdition: vi.fn() }));

function session(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  } as Storage;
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

async function bootWith(
  snapshot: SidebarEditionSnapshot | undefined,
  ctx: DshClientContext,
  register: () => void,
): Promise<void> {
  const hook = await import('@/shared/hooks/runtime/sidebar-edition');
  vi.mocked(hook.readSidebarEdition).mockResolvedValue(snapshot);
  const { bootSidebarEdition } = await import('../edition-boot');
  bootSidebarEdition(ctx, register);
  await vi.advanceTimersByTimeAsync(0);
}

describe('客户端按"用户选的"落左栏', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal('sessionStorage', session());
    vi.stubGlobal('location', { reload: vi.fn() });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('★ 选了自定义、官方还挂着：先等；官方一让位就注册我们自己的', async () => {
    const { ctx, setPresent } = harness(true);
    const register = vi.fn();
    await bootWith({ edition: 'official', preferred: 'custom' }, ctx, register);
    expect(register).not.toHaveBeenCalled();
    setPresent(false);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('★ 选了自定义、官方已经不在：立刻注册，不空着', async () => {
    const { ctx } = harness(false);
    const register = vi.fn();
    await bootWith({ edition: 'official', preferred: 'custom' }, ctx, register);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('★ 选了官方、官方在场：交给 dsh 自己，什么都不抢', async () => {
    const { ctx } = harness(true);
    const register = vi.fn();
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    await bootWith({ edition: 'official', preferred: 'official' }, ctx, register);
    await vi.advanceTimersByTimeAsync(6000);
    expect(register).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('★ 卸载后晚到的快照 / 超时不再动左栏，也不把 edition 写回', async () => {
    const { ctx, unload } = harness(false);
    const register = vi.fn();
    const hook = await import('@/shared/hooks/runtime/sidebar-edition');
    let resolveSnapshot: (value: SidebarEditionSnapshot | undefined) => void = () => undefined;
    vi.mocked(hook.readSidebarEdition).mockReturnValue(
      new Promise((resolve) => {
        resolveSnapshot = resolve;
      }),
    );
    const { bootSidebarEdition } = await import('../edition-boot');
    const { runtimeSidebarEdition } = await import('../edition');
    bootSidebarEdition(ctx, register);
    unload();
    await vi.advanceTimersByTimeAsync(6000);
    expect(register).not.toHaveBeenCalled();
    resolveSnapshot({ edition: 'custom', preferred: 'custom' });
    await vi.advanceTimersByTimeAsync(0);
    expect(register).not.toHaveBeenCalled();
    expect(runtimeSidebarEdition()).toBe('official');
  });

  it('★ 自定义档但组合没跟上（官方还在场）：等官方让位，不立刻刷新，也不硬抢座位', async () => {
    const { ctx, setPresent } = harness(true);
    const register = vi.fn();
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    await bootWith({ edition: 'custom', preferred: 'custom' }, ctx, register);
    expect(reload).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    setPresent(false);
    expect(register).toHaveBeenCalledTimes(1);
  });
});
