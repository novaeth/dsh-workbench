import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import { UNIT_MANIFESTS_ROUTE } from '@dsh-workbench/shared/contract/protocol/unit-manifests';

const sources: FakeEventSource[] = [];

class FakeEventSource {
  onmessage: ((event: { readonly data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    sources.push(this);
  }

  close(): void {}
}

function manifest(id: string): UnitManifest {
  return {
    id,
    titleKey: `${id}.title`, card: { order: 10 },
    tools: [],
    host: { inject: [] },
  };
}

function stubFetch(hold = false): {
  manifestsCalls: () => number;
  otherCalls: () => number;
  release: (index: number) => void;
} {
  const resolvers: Array<() => void> = [];
  let manifests = 0;
  let others = 0;
  vi.stubGlobal('fetch', (url: string) => {
    if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
      others += 1;
      return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
    }
    manifests += 1;
    const answer = () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, manifests: [manifest('late-module')] }),
    });
    if (!hold) return Promise.resolve(answer());
    return new Promise((resolve) => resolvers.push(() => resolve(answer())));
  });
  return {
    manifestsCalls: () => manifests,
    otherCalls: () => others,
    release: (index) => resolvers[index]?.(),
  };
}

function sourceOf(): FakeEventSource {
  const source = sources[sources.length - 1];
  if (source === undefined) throw new Error('变更流没连上');
  return source;
}

function sync(rev: number): void {
  sourceOf().onmessage?.({ data: JSON.stringify({ epoch: 'e1', rev, facts: [] }) });
}

function frame(facts: readonly string[], rev: number): void {
  sourceOf().onmessage?.({ data: JSON.stringify({ rev, facts }) });
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.unstubAllGlobals();
  sources.length = 0;
  vi.resetModules();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createUnitManifestsReader', () => {
  it('★ 清单那条事实一动，浏览器就重读一次（不刷新页面也看得见装卸）', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    const fetchState = stubFetch();
    const store = createUnitManifestsReader();

    store.refresh();
    await flush();
    expect(fetchState.manifestsCalls()).toBe(1);

    sync(1);
    await flush();
    expect(fetchState.manifestsCalls()).toBe(1);

    frame(['unit-manifests'], 2);
    await flush();

    expect(fetchState.manifestsCalls()).toBe(2);
    expect(store.snapshot().manifests.map((item) => item.id)).toEqual(['late-module']);
    expect(store.snapshot().settled).toBe(true);
  });

  it('★ 别的事实动了不重读：清单只认它自己那条事实', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    const fetchState = stubFetch();
    const store = createUnitManifestsReader();

    store.refresh();
    await flush();
    sync(1);
    await flush();

    frame(['capability'], 2);
    frame(['panels'], 3);
    await flush();

    expect(fetchState.manifestsCalls()).toBe(1);
  });

  it('★ 走推送那条路：只开一条 SSE，不去轮询 changes', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    const fetchState = stubFetch();
    const store = createUnitManifestsReader();

    store.refresh();
    await flush();
    sync(1);
    frame(['unit-manifests'], 2);
    await flush();

    expect(sources).toHaveLength(1);
    expect(sources[0]?.url).toContain('since=');
    expect(fetchState.otherCalls()).toBe(0);
  });

  it('★ 合并并发：一次读还在飞的时候又来了信号，只补读一次', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    const fetchState = stubFetch(true);
    const store = createUnitManifestsReader();

    store.refresh();
    sync(1);
    frame(['unit-manifests'], 2);
    frame(['unit-manifests'], 3);
    expect(fetchState.manifestsCalls()).toBe(1);

    fetchState.release(0);
    await flush();

    expect(fetchState.manifestsCalls()).toBe(2);
    fetchState.release(1);
    await flush();
    expect(fetchState.manifestsCalls()).toBe(2);
  });

  it('★ 503 只打一次：失败就登记，不自己重试（用户点重试再读）', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      return Promise.resolve({
        ok: false,
        status: 503,
        json: async () => ({ ok: false, error: { code: 'busy', message: '宿主还没起来' } }),
      });
    });
    const store = createUnitManifestsReader();

    store.refresh();
    for (let round = 0; round < 6; round += 1) await flush();

    expect(calls).toBe(1);
    expect(store.snapshot().manifests).toEqual([]);
    expect(store.snapshot().problem).toEqual({
      kind: 'error',
      message: expect.stringContaining('503'),
    });
  });

  it('★ 清单里还缺刚注册的 unit（读者先到）也会再读一次，卡片才挂得上', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { createUnitManifestsReader } = await import('../manifests');
    const { createClientUnitRegistry } = await import('@/kernel/client/registry');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      const manifests = calls === 1 ? [manifest('panels')] : [manifest('panels'), manifest('hello')];
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, manifests }) });
    });
    const store = createUnitManifestsReader();
    const units = createClientUnitRegistry({ manifests: store, onUnknownUnit: () => store.refresh() });

    store.refresh();
    await flush();
    units.register({ unit: 'hello', card: () => null });

    for (let round = 0; round < 10; round += 1) await flush();

    expect(calls).toBeGreaterThan(1);
    expect(units.manifests().map((item) => item.id)).toEqual(['hello']);
    warn.mockRestore();
  });

  it('★ 一直 503 也不自己重试：只打一次', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      return Promise.resolve({ ok: false, status: 503, json: async () => ({ ok: false }) });
    });
    const store = createUnitManifestsReader();

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();

    expect(calls).toBe(1);
  });

  it('★ 一次读不到就登记成"读失败了"，界面才分得清空态与故障', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      return Promise.resolve({ ok: false, status: 503, json: async () => ({ ok: false }) });
    });
    const store = createUnitManifestsReader();

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();

    expect(store.snapshot().problem).not.toBeNull();
  });

  it('读成功之后把"读失败"清掉（恢复后不再挂着错误）', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      if (calls === 1) return Promise.resolve({ ok: false, status: 503, json: async () => ({ ok: false }) });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, manifests: [manifest('hello')] }),
      });
    });
    const store = createUnitManifestsReader();

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();
    expect(store.snapshot().problem).not.toBeNull();

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();

    expect(store.snapshot().problem).toBeNull();
  });

  it('★ 清单一直不返回：有界超时到点就登记成「超时」，不无限「正在读取模块清单…」', async () => {
    const { createUnitManifestsReader, UNIT_MANIFEST_READ_TIMEOUT_MS } = await import('../manifests');
    expect(UNIT_MANIFEST_READ_TIMEOUT_MS).toBe(15_000);
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      return new Promise(() => {});
    });
    const store = createUnitManifestsReader({ timeoutMs: 15 });

    store.refresh();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(calls).toBe(1);
    expect(store.snapshot().problem).toEqual({
      kind: 'timeout',
      message: '读取模块清单超时：宿主在 15 毫秒 内没有返回清单',
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(calls).toBe(1);
    expect(store.snapshot().problem?.kind).toBe('timeout');
  });

  it('★ 超时之后点「重试」：再读成功就是正常清单，超时问题清干净', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      if (calls === 1) return new Promise(() => {});
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, manifests: [manifest('argocd')] }),
      });
    });
    const store = createUnitManifestsReader({ timeoutMs: 10 });

    store.refresh();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(store.snapshot().problem?.kind).toBe('timeout');

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();

    expect(calls).toBe(2);
    expect(store.snapshot().problem).toBeNull();
    expect(store.snapshot().manifests.map((item) => item.id)).toEqual(['argocd']);
  });

  it('★ 注册到宿主没担保的 unit 时那次重读还在（onUnknownUnit 那条路）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { createUnitManifestsReader } = await import('../manifests');
    const { createClientUnitRegistry } = await import('@/kernel/client/registry');
    const fetchState = stubFetch();
    const store = createUnitManifestsReader();
    const units = createClientUnitRegistry({ manifests: store, onUnknownUnit: () => store.refresh() });

    store.refresh();
    await flush();
    expect(fetchState.manifestsCalls()).toBe(1);

    units.register({ unit: 'ghost', card: () => null });
    await flush();

    expect(fetchState.manifestsCalls()).toBe(2);
    expect(units.refusals().map((item) => item.unit)).toEqual(['ghost']);
    warn.mockRestore();
  });

  it('★ 工作台说清哪几个模块被拒：不再空等 30 次，也不在看板上挂横幅', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { createUnitManifestsReader } = await import('../manifests');
    const { createClientUnitRegistry } = await import('@/kernel/client/registry');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          manifests: [manifest('panels')],
          refusals: [
            {
              unit: 'jj-news',
              pkg: '@pkg/module-jj-news',
              reasons: ['dsh.workbench.apiVersion 是 1，这里只认 3'],
            },
          ],
        }),
      });
    });
    const store = createUnitManifestsReader();
    const units = createClientUnitRegistry({ manifests: store, onUnknownUnit: () => store.refresh() });

    store.refresh();
    await flush();
    units.register({ unit: 'jj-news', card: () => null });
    for (let round = 0; round < 8; round += 1) await flush();

    expect(store.snapshot().problem).toBeNull();
    expect(units.refusals().map((item) => item.unit)).toEqual(['jj-news']);
    expect(calls).toBeLessThan(5);
    warn.mockRestore();
  });

  it('★ 清单缺刚注册的 unit：只补读一次，不报读失败', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { createUnitManifestsReader } = await import('../manifests');
    const { createClientUnitRegistry } = await import('@/kernel/client/registry');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, manifests: [manifest('panels')] }),
      });
    });
    const store = createUnitManifestsReader();
    const units = createClientUnitRegistry({ manifests: store, onUnknownUnit: () => store.refresh() });

    store.refresh();
    await flush();
    units.register({ unit: 'ghost', card: () => null });
    for (let round = 0; round < 10; round += 1) await flush();

    expect(store.snapshot().problem).toBeNull();
    expect(calls).toBe(2);
    warn.mockRestore();
  });
});

describe('市场失败卡上的「重试」：清单重读是真动作', () => {
  it('★ 清单读失败后点「重试」：再发一次清单 GET，读成功就恢复清单与失败态', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    const { reloadUnitManifests } = await import('@/app/layouts/market/market/use-market-reload');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      if (calls === 1) {
        return Promise.resolve({ ok: false, status: 503, json: async () => ({ ok: false }) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, manifests: [manifest('argocd')] }),
      });
    });
    const store = createUnitManifestsReader();

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();
    expect(calls).toBe(1);
    expect(store.snapshot().problem).not.toBeNull();
    expect(store.snapshot().manifests).toEqual([]);

    reloadUnitManifests();
    for (let round = 0; round < 8; round += 1) await flush();

    expect(calls).toBe(2);
    expect(store.snapshot().problem).toBeNull();
    expect(store.snapshot().manifests.map((item) => item.id)).toEqual(['argocd']);
  });

  it('★ 重试入口不动原有自动重读：清单事实一动照样再读一次并恢复', async () => {
    const { createUnitManifestsReader } = await import('../manifests');
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!String(url).includes(UNIT_MANIFESTS_ROUTE)) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ ok: false }) });
      }
      calls += 1;
      if (calls === 1) {
        return Promise.resolve({ ok: false, status: 503, json: async () => ({ ok: false }) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, manifests: [manifest('argocd')] }),
      });
    });
    const store = createUnitManifestsReader();

    store.refresh();
    for (let round = 0; round < 8; round += 1) await flush();
    expect(store.snapshot().problem).not.toBeNull();

    sync(1);
    frame(['unit-manifests'], 2);
    for (let round = 0; round < 8; round += 1) await flush();

    expect(calls).toBe(2);
    expect(store.snapshot().problem).toBeNull();
    expect(store.snapshot().manifests.map((item) => item.id)).toEqual(['argocd']);
  });

  it('★ 两条用户重试路径都接上清单重读：失败卡「重试」（reload force）与「检查全部更新」（recheck）', async () => {
    const source = readFileSync(
      new URL('../../layouts/market/market/use-market-reload.ts', import.meta.url),
      'utf8',
    );
    const reloadBody = source.slice(
      source.indexOf('const reload = useCallback'),
      source.indexOf('const check = useCallback'),
    );
    const recheckBody = source.slice(
      source.indexOf('const recheck = useCallback'),
      source.indexOf('const checkPart = useCallback'),
    );

    expect(reloadBody).toContain('reloadUnitManifests();');
    expect(recheckBody).toContain('reloadUnitManifests();');
  });
});
