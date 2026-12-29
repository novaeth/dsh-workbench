import { describe, expect, it, vi } from 'vitest';
import { createAddModuleSession } from '../market/add/add-module-session';
import { useMarketReload, type MarketReloadInput } from '../market/market/use-market-reload';
import { addModuleHarness } from '../market/__tests__/add-module-session-harness';

const capability = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    invalidateCapabilities: vi.fn(() => {
      order.push('invalidate');
    }),
    markNextProbeSilent: vi.fn(() => {
      order.push('markSilent');
    }),
    scheduleCapabilityReprobe: vi.fn(() => {
      order.push('schedule');
    }),
    dropCapabilityConclusion: vi.fn((unit: string) => {
      order.push(`drop:${unit}`);
    }),
    readCapabilities: vi.fn(async () => undefined),
  };
});

vi.mock('@/shared/hooks/runtime/capability-store', () => ({
  invalidateCapabilities: capability.invalidateCapabilities,
  markNextProbeSilent: capability.markNextProbeSilent,
  scheduleCapabilityReprobe: capability.scheduleCapabilityReprobe,
  dropCapabilityConclusion: capability.dropCapabilityConclusion,
  readCapabilities: capability.readCapabilities,
}));

const hooks = vi.hoisted(() => ({
  cursor: 0,
  values: [] as unknown[],
  deps: [] as (readonly unknown[] | undefined)[],
  refs: [] as Array<{ current: unknown }>,
  pending: [] as Array<() => void>,
}));

vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const at = hooks.cursor;
    hooks.cursor += 1;
    if (!(at in hooks.values)) {
      hooks.values[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const set = (next: unknown): void => {
      hooks.values[at] =
        typeof next === 'function'
          ? (next as (previous: unknown) => unknown)(hooks.values[at])
          : next;
    };
    return [hooks.values[at], set];
  },
  useRef: (initial: unknown) => {
    const at = hooks.cursor;
    hooks.cursor += 1;
    if (hooks.refs[at] === undefined) hooks.refs[at] = { current: initial };
    return hooks.refs[at];
  },
  useCallback: (fn: unknown) => {
    hooks.cursor += 1;
    return fn;
  },
  useEffect: (effect: () => void, deps?: readonly unknown[]) => {
    const at = hooks.cursor;
    hooks.cursor += 1;
    const previous = hooks.deps[at];
    const changed =
      previous === undefined ||
      deps === undefined ||
      deps.length !== previous.length ||
      deps.some((dep, index) => !Object.is(dep, previous[index]));
    hooks.deps[at] = deps;
    if (changed) hooks.pending.push(effect);
  },
}));

function render<T>(run: () => T): T {
  hooks.cursor = 0;
  hooks.values = [];
  hooks.deps = [];
  hooks.refs = [];
  hooks.pending = [];
  const result = run();
  const pending = hooks.pending;
  hooks.pending = [];
  for (const effect of pending) effect();
  return result;
}

describe('能力结论的意图级接线', () => {
  const reloadInput = (over: Partial<MarketReloadInput> = {}): MarketReloadInput => ({
    checkedAt: Date.now(),
    forceProbe: vi.fn(() => capability.order.push('forceProbe')),
    reloadCapability: vi.fn(),
    reloadVersions: vi.fn(),
    reloadSnapshot: vi.fn(),
    ...over,
  });

  it('★ 市场强制刷新：先失效能力读数，再走可见强探，最后排一次复探', () => {
    capability.order.length = 0;
    capability.scheduleCapabilityReprobe.mockClear();
    const forceProbe = vi.fn(() => capability.order.push('forceProbe'));
    const market = render(() => useMarketReload(reloadInput({ forceProbe })));
    capability.order.length = 0;

    market.reload({ force: true });

    expect(capability.order).toEqual(['invalidate', 'forceProbe', 'schedule']);
    expect(capability.scheduleCapabilityReprobe).toHaveBeenCalledTimes(1);
  });

  it('★ 市场复核只失效并强探，不排复探', () => {
    capability.order.length = 0;
    capability.scheduleCapabilityReprobe.mockClear();
    const forceProbe = vi.fn(() => capability.order.push('forceProbe'));
    const market = render(() => useMarketReload(reloadInput({ forceProbe })));
    capability.order.length = 0;

    market.recheck();

    expect(capability.order).toEqual(['invalidate', 'forceProbe']);
    expect(capability.scheduleCapabilityReprobe).not.toHaveBeenCalled();
  });

  it('★ 进页读数过期：先标静默，再强探一次，不排复探', () => {
    capability.order.length = 0;
    const forceProbe = vi.fn(() => capability.order.push('forceProbe'));

    render(() => useMarketReload(reloadInput({ checkedAt: null, forceProbe })));

    expect(capability.order).toEqual(['markSilent', 'forceProbe']);
    expect(forceProbe).toHaveBeenCalledTimes(1);
  });

  it('进页读数还新鲜：不标静默也不强探', () => {
    capability.order.length = 0;
    const forceProbe = vi.fn(() => capability.order.push('forceProbe'));

    render(() => useMarketReload(reloadInput({ checkedAt: Date.now(), forceProbe })));

    expect(capability.order).toEqual([]);
  });

  it('★ 安装落地后按 applied unit 丢弃旧能力结论', async () => {
    const h = addModuleHarness({
      preset: { spec: '@p/mod' },
      write: () =>
        Promise.resolve({
          ok: true,
          value: {
            change: { application: 'applied' as const, stage: 'install' as const, changed: true, target: '@p/mod' },
            module: { kind: 'module' as const, pkg: '@p/mod', unit: 'demo' },
            supply: { state: 'installed' as const },
          },
        }),
    });
    const session = createAddModuleSession(h.deps);
    session.install();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(h.dropped).toEqual(['demo']);
    expect(h.installed).toEqual([undefined]);
  });
});
