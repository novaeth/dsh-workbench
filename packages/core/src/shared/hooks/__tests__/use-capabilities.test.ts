/* eslint-disable react-hooks/rules-of-hooks */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cells = vi.hoisted(() => ({
  cursor: 0,
  deps: [] as (readonly unknown[] | undefined)[],
  refs: [] as Array<{ current: unknown }>,
  pending: [] as Array<() => void>,
}));

vi.mock('react', () => ({
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  useRef: (initial: unknown) => {
    const at = cells.cursor;
    cells.cursor += 1;
    if (cells.refs[at] === undefined) cells.refs[at] = { current: initial };
    return cells.refs[at];
  },
  useCallback: (fn: unknown) => {
    cells.cursor += 1;
    return fn;
  },
  useEffect: (effect: () => void, deps?: readonly unknown[]) => {
    const at = cells.cursor;
    cells.cursor += 1;
    const previous = cells.deps[at];
    const changed =
      previous === undefined ||
      deps === undefined ||
      deps.length !== previous.length ||
      deps.some((dep, index) => !Object.is(dep, previous[index]));
    cells.deps[at] = deps;
    if (changed) cells.pending.push(effect);
  },
}));

const store = vi.hoisted(() => {
  const state = {
    reads: [] as Array<{ readonly mode: string; readonly silent: boolean }>,
    silent: false,
    readCapabilities: vi.fn(async (options: { readonly mode: string; readonly silent?: boolean }) => {
      state.reads.push({ mode: options.mode, silent: options.silent === true });
    }),
    consumeNextProbeSilent: vi.fn(() => {
      const silent = state.silent;
      state.silent = false;
      return silent;
    }),
    getSnapshot: () => null,
    subscribe: () => () => undefined,
    getProbeSnapshot: () => ({ checkedAt: null, checking: false, failed: false }),
    subscribeProbe: () => () => undefined,
  };
  return state;
});

vi.mock('../runtime/capability-store', () => ({ currentCapabilityStore: () => store }));

import { shouldForce, useCapabilities, useCapabilityProbe } from '../runtime/use-capabilities';

function mount(refreshToken: number, reloadToken = 0): void {
  cells.cursor = 0;
  cells.pending = [];
  useCapabilities(refreshToken, reloadToken);
  const pending = cells.pending;
  cells.pending = [];
  for (const effect of pending) effect();
}

beforeEach(() => {
  cells.cursor = 0;
  cells.deps = [];
  cells.refs = [];
  cells.pending = [];
  store.reads.length = 0;
  store.silent = false;
  store.readCapabilities.mockClear();
  store.consumeNextProbeSilent.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('shouldForce', () => {
  it('首次挂载（token 没变）→ 不强探（命中宿主缓存）', () => {
    expect(shouldForce(0, 0)).toBe(false);
  });

  it('用户刷新过（token 变了）→ 强探', () => {
    expect(shouldForce(1, 0)).toBe(true);
    expect(shouldForce(7, 3)).toBe(true);
  });

  it('同一个 token 反复渲染 → 一直不强探（不是"变了以后每次都强探"）', () => {
    const initial = 2;
    expect(shouldForce(2, initial)).toBe(false);
    expect(shouldForce(2, initial)).toBe(false);
  });

  it('★ 凭据变过之后，后面每一轮（事实推送）都不再强探', () => {
    let previous = 0;
    const forced = [0, 0, 1, 1, 1].map((token) => {
      const force = shouldForce(token, previous);
      previous = token;
      return force;
    });

    expect(forced).toEqual([false, false, true, false, false]);
  });
});

describe('useCapabilities 把刷新令牌映射成读取意图', () => {
  it('首次挂载走缓存读；刷新令牌没变不重读', () => {
    mount(0);
    mount(0);

    expect(store.reads).toEqual([{ mode: 'cache', silent: false }]);
  });

  it('★ 刷新令牌变了才强探，之后同一令牌的渲染回到缓存读', () => {
    mount(0);
    mount(3);
    mount(3);

    expect(store.reads).toEqual([
      { mode: 'cache', silent: false },
      { mode: 'force', silent: false },
    ]);
  });

  it('reloadToken 变了但刷新令牌没变：还是缓存读', () => {
    mount(2, 0);
    mount(2, 1);

    expect(store.reads).toEqual([
      { mode: 'cache', silent: false },
      { mode: 'cache', silent: false },
    ]);
  });

  it('★ 下一次探测被标静默：这一次读取带 silent 并把它用掉', () => {
    mount(0);
    store.silent = true;
    mount(1);
    mount(2);

    expect(store.consumeNextProbeSilent).toHaveBeenCalledTimes(3);
    expect(store.reads).toEqual([
      { mode: 'cache', silent: false },
      { mode: 'force', silent: true },
      { mode: 'force', silent: false },
    ]);
  });

  it('useCapabilityProbe 读探针快照', () => {
    expect(useCapabilityProbe()).toEqual({ checkedAt: null, checking: false, failed: false });
  });
});
