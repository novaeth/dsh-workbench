import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import { useAddModule } from '../market/add/use-add-module';
import { useMarketReload, type MarketReloadInput } from '../market/market/use-market-reload';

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

const write = vi.hoisted(() => ({
  busy: false,
  failed: null,
  detail: null,
  send: vi.fn(async () => ({
    ok: true,
    value: {
      change: { application: 'applied' },
      module: { kind: 'module', unit: 'demo' },
      supply: {},
    },
  })),
  fail: vi.fn(),
  clear: vi.fn(),
}));

vi.mock('@/shared/hooks/runtime/use-host-write', () => ({ useHostWrite: () => write }));
vi.mock('@/shared/hooks/data/use-visible-busy', () => ({
  useVisibleBusy: () => ({ busy: false, settling: false }),
}));
vi.mock('@/shared/hooks/data/bundle-queries', () => ({
  readBundleInspection: vi.fn(() => new Promise(() => undefined)),
  readBundleRegistries: vi.fn(async () => ({
    ok: true,
    registries: {
      registry: 'https://registry.npmjs.org',
      resolved: 'https://registry.npmjs.org',
      fallbackRegistries: [],
    },
  })),
}));
vi.mock('@/app/layouts/rightbar/market-state/market-action-runtime', () => ({
  beginMarketAddTask: vi.fn(() => true),
  failMarketAddTask: vi.fn(),
  markMarketAddTaskUnresponsive: vi.fn(),
  settleMarketAddTask: vi.fn(),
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

async function flush(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('左栏那枚徽标：更新跑着的那一单元不许点亮（接线判据）', () => {
  it('★ 市场页发的就是行快照那同一个 id（不是照行状态另算一份）', () => {
    const view = read('rightbar/market-sections/MarketView.tsx');
    const scene = read('market/market/market-scene.ts');

    expect(scene).toContain('const busyId = heldIdOf(pending, steady.held);');
    expect(view).toContain('usePublishMarketBusy(busyId);');
    expect(read('rightbar/market-state/market-busy.ts')).toContain(
      'publishMarketBusy(id === null ? [] : [id]);',
    );
  });

  it('★ 入口徽标只读市场端点算出的 badge，不再另算一份', () => {
    const panel = read('market/panel.tsx');
    const scene = read('market/market/market-scene.ts');

    expect(scene).toContain('useMarketSnapshot(0)');
    expect(scene).toContain('useMarketProjection(');
    expect(panel).toContain('.badge');
    expect(panel).not.toContain('marketHintOf');
  });

  it('★ 发布方与读取方是同一份事实（各自造集合 = 会漂的第二份口径）', () => {
    const busy = read('rightbar/market-state/market-busy.ts');

    expect(busy).toContain('export function publishMarketBusy');
    expect(busy).toContain('export function useMarketBusy');
  });
});

describe('装的过程中 / 刚装完那一下：只读市场端点（接线判据）', () => {
  it('★ 装入口不再自己发「正在装 / 已经落地」：进度与落地都归宿主 journal', () => {
    const hook = read('market/add/use-add-module.ts');

    expect(hook).not.toContain('usePublishMarketInstalling(');
    expect(hook).not.toContain('publishMarketApplied(');
  });

  it('★ 发现页不再自己装：只把规格交给添加模块对话框', () => {
    const discover = read('market/discover/use-discover.ts');

    expect(discover).toContain('onAddModule(');
    expect(discover).not.toContain("action: 'install-version'");
    expect(discover).not.toContain('usePublishMarketInstalling(');
  });

  it('★ 装模块一步到位：装完包接着装它声明的依赖（模块行路径回到 supplyAfter）', () => {
    const route = read('../../modules/panels/model/market-routes/market-route.ts');
    const dispatch = read('../../modules/panels/model/market-routes/market-dispatch.ts');

    expect(route).toContain('supply: await deps.supplyAfter(module, change)');
    expect(dispatch).not.toContain('await market.install(outcome.module.unit);');
  });
});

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
    vi.useFakeTimers();
    try {
      capability.order.length = 0;
      capability.dropCapabilityConclusion.mockClear();
      write.send.mockClear();
      const onInstalled = vi.fn();
      const t = ((key: string) => key) as Translate;
      const state = render(() =>
        useAddModule({
          t,
          onInstalled,
          failedText: 'failed',
          inspectTimeoutText: 'timeout',
          preset: { spec: '@p/mod' },
        }),
      );

      state.install();
      await flush();

      expect(capability.dropCapabilityConclusion).toHaveBeenCalledWith('demo');
      expect(onInstalled).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
