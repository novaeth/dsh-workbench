import { describe, expect, it } from 'vitest';
import type { ApiResponse, WriteOutcome } from '@dsh-workbench/shared';
import type {
  DiscoverEntry,
  DiscoverPayload,
  DiscoverSourceRow,
  DiscoverVersionRow,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { createDiscoverSession } from '../discover/discover-session';
import {
  ENTRY,
  SOURCE_A,
  SOURCE_B,
  VERSION,
  discoverHarness,
} from './discover-session-harness';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
}

function ready(over: Partial<DiscoverPayload> = {}): ApiResponse<DiscoverPayload> {
  return {
    ok: true,
    state: 'ready',
    sources: [SOURCE_A, SOURCE_B],
    selected: 'a',
    entries: [ENTRY],
    fetchedAt: 1,
    ...over,
  };
}

function sources(selected: string | null = 'a', over: Partial<MarketSourcesPayload> = {}): ApiResponse<MarketSourcesPayload> {
  return { ok: true, sources: [SOURCE_A, SOURCE_B], selected, ...over };
}

function entryOf(name: string, over: Partial<DiscoverEntry> = {}): DiscoverEntry {
  return {
    name,
    title: { zh: name },
    labels: ['one'],
    versions: [VERSION],
    latestVersion: '1.0.0',
    ...over,
  };
}

function versionOf(over: Partial<DiscoverVersionRow> = {}): DiscoverVersionRow {
  return {
    version: '1.0.0',
    source: { type: 'npm' },
    compat: 'ok',
    install: 'not-installed',
    prerelease: false,
    ...over,
  };
}

describe('discover session：激活、首读与快照', () => {
  it('★ 初始快照 loading 为 true；activate 只跑一次并并发读来源与清单', async () => {
    const h = discoverHarness();
    const session = createDiscoverSession(h.deps);

    expect(session.snapshot()).toMatchObject({
      loading: true,
      slow: false,
      failure: null,
      payload: null,
      selected: null,
      sources: [],
      entries: [],
    });

    session.activate();
    session.activate();
    await flush();
    expect(h.reads).toEqual({ discover: 1, sources: 1 });
    expect(session.snapshot()).toMatchObject({
      loading: false,
      selected: 'a',
      payload: { selected: 'a' },
      entries: [ENTRY],
    });
    expect(session.snapshot().sources).toEqual([SOURCE_A, SOURCE_B]);
  });

  it('load 成功保留 transports；来源读回按主机合并并保留别的主机', async () => {
    let reads = 0;
    const h = discoverHarness({
      readDiscover: () => Promise.resolve(ready({ entries: [] })),
      readSources: () => {
        reads += 1;
        return Promise.resolve(
          reads === 1
            ? sources('a', { transports: { a: 'ssh', b: 'https' } })
            : sources('a', { transports: { a: 'https' } }),
        );
      },
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    expect(session.snapshot().transports).toEqual({ a: 'ssh', b: 'https' });

    session.reload();
    await flush();
    expect(session.snapshot().transports).toEqual({ a: 'ssh', b: 'https' });

    session.enableSource('a');
    await flush();
    expect(reads).toBe(2);
    expect(session.snapshot().transports).toEqual({ a: 'https', b: 'https' });
  });

  it('读失败置读失败文案并保留旧 payload；来源读失败同一文案', async () => {
    let failDiscover = false;
    const h = discoverHarness({
      readDiscover: () =>
        Promise.resolve(
          failDiscover
            ? { ok: false as const, error: { code: 'http' as const, message: 'down' } }
            : ready(),
        ),
      readSources: () =>
        Promise.resolve(sources()),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    const oldPayload = session.snapshot().payload;

    failDiscover = true;
    session.reload();
    await flush();
    expect(session.snapshot().failure).toBe('panels.discover.unreadable');
    expect(session.snapshot().payload).toBe(oldPayload);
    expect(session.snapshot().loading).toBe(false);

    const sourceFailed = discoverHarness({
      readDiscover: () => Promise.resolve(ready()),
      readSources: () =>
        Promise.resolve({ ok: false as const, error: { code: 'http' as const, message: 'down' } }),
    });
    const second = createDiscoverSession(sourceFailed.deps);
    second.activate();
    await flush();
    expect(second.snapshot().failure).toBe('panels.discover.unreadable');
  });

  it('★ 8s 慢提示与 dispose 清定时器', async () => {
    const discover = deferred<ApiResponse<DiscoverPayload>>();
    const source = deferred<ApiResponse<MarketSourcesPayload>>();
    const h = discoverHarness({
      readDiscover: () => discover.promise,
      readSources: () => source.promise,
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    expect(session.snapshot().loading).toBe(true);
    h.timers.advance(7_999);
    expect(session.snapshot().slow).toBe(false);
    h.timers.advance(1);
    expect(session.snapshot().slow).toBe(true);

    discover.resolve(ready());
    source.resolve(sources());
    await flush();
    expect(session.snapshot()).toMatchObject({ loading: false, slow: false });

    const second = discoverHarness({
      readDiscover: () => new Promise(() => undefined),
      readSources: () => new Promise(() => undefined),
    });
    const pending = createDiscoverSession(second.deps);
    pending.activate();
    expect(second.timers.pending()).toBe(1);
    pending.dispose();
    expect(second.timers.pending()).toBe(0);
  });

  it('★ 后发读取取消先发读取，晚到的旧结果不发布', async () => {
    const first = deferred<ApiResponse<DiscoverPayload>>();
    const second = deferred<ApiResponse<DiscoverPayload>>();
    let calls = 0;
    const h = discoverHarness({
      readDiscover: () => {
        calls += 1;
        return calls === 1 ? first.promise : second.promise;
      },
      readSources: () => Promise.resolve(sources()),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await Promise.resolve();
    session.reload();
    await Promise.resolve();
    first.resolve(ready({ entries: [] }));
    await flush();
    expect(session.snapshot().payload).toBeNull();

    second.resolve(ready({ entries: [ENTRY] }));
    await flush();
    expect(session.snapshot().entries).toEqual([ENTRY]);
  });
});

describe('discover session：事实订阅与写状态', () => {
  it('activate 后事实变化触发强制重读，dispose 退订', async () => {
    const h = discoverHarness();
    const session = createDiscoverSession(h.deps);
    expect(h.factListeners.size).toBe(0);
    session.activate();
    await flush();
    expect(h.factListeners.size).toBe(1);
    expect(h.reads.discover).toBe(1);

    h.emitFact();
    await flush();
    expect(h.reads.discover).toBe(2);
    expect(h.discoverReads.at(-1)).toEqual({ force: true });

    session.dispose();
    expect(h.factListeners.size).toBe(0);
    h.emitFact();
    await flush();
    expect(h.reads.discover).toBe(2);
  });

  it('写开始 busy 且清 writeFailed；失败留 writeFailed 并恢复旧来源与旧列表', async () => {
    const pending = deferred<WriteOutcome<unknown>>();
    const writes: Array<Record<string, unknown>> = [];
    const h = discoverHarness({
      readDiscover: () => Promise.resolve(ready()),
      readSources: () => Promise.resolve(sources()),
      writeSources: (body) => {
        writes.push(body);
        return pending.promise;
      },
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    const oldPayload = session.snapshot().payload;
    session.setQuery('keep');
    session.setCategory('cat');
    session.toggleLabel('one');
    session.setSort('published');
    session.openDetail(ENTRY.name);

    session.selectSource('b');
    expect(writes[0]).toEqual({ action: 'select', id: 'b' });
    expect(session.snapshot()).toMatchObject({
      selected: 'b',
      payload: null,
      loading: true,
      busy: true,
      writeFailed: null,
      query: 'keep',
      category: 'cat',
      selectedLabels: ['one'],
      sort: 'published',
    });
    expect(session.snapshot().sources).toEqual([SOURCE_A, SOURCE_B]);

    pending.resolve({ ok: false, message: 'denied' });
    await flush();
    expect(session.snapshot()).toMatchObject({
      selected: 'a',
      payload: oldPayload,
      loading: false,
      busy: false,
      writeFailed: 'denied',
      query: 'keep',
      category: 'cat',
      selectedLabels: ['one'],
      sort: 'published',
    });
    expect(session.snapshot().detailEntry?.name).toBe(ENTRY.name);
    expect(h.invalidations()).toBe(0);
    expect(h.refreshes()).toBe(0);
    expect(h.reads).toEqual({ discover: 2, sources: 2 });
  });
});

describe('discover session：当前来源与筛选重置', () => {
  it('★ 选择成功且 selected 变化才重置；顺序是 invalidate → 重读来源 → 重读清单 → refresh', async () => {
    const events: string[] = [];
    const writes: Array<Record<string, unknown>> = [];
    let server = 'a';
    const h = discoverHarness({
      readDiscover: () => {
        events.push('discover');
        return Promise.resolve(ready({ selected: server, entries: [ENTRY] }));
      },
      readSources: () => {
        events.push('sources');
        return Promise.resolve(sources(server));
      },
      writeSources: (body) => {
        writes.push(body);
        if (body['action'] === 'select') server = 'b';
        return Promise.resolve({ ok: true, value: { selected: server } });
      },
      invalidateMarketSource: () => {
        events.push('invalidate');
      },
      refreshMarketSource: async () => {
        events.push('refresh');
      },
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    events.length = 0;
    session.setQuery('keep');
    session.setCategory('cat');
    session.toggleLabel('one');
    session.setSort('published');
    session.openDetail(ENTRY.name);

    session.selectSource('b');
    await flush();
    expect(events).toEqual(['invalidate', 'sources', 'discover', 'refresh']);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual({ action: 'select', id: 'b' });
    expect(session.snapshot()).toMatchObject({
      selected: 'b',
      query: '',
      category: null,
      selectedLabels: [],
      sort: 'default',
      detailEntry: null,
    });
    expect(session.snapshot().payload?.selected).toBe('b');

    const before = writes.length;
    session.selectSource('b');
    await flush();
    expect(writes.length).toBe(before);
  });

  it('写成但 selected 没变：不重置筛选，也不失效 / 重算', async () => {
    const h = discoverHarness({
      writeSources: () => Promise.resolve({ ok: true, value: { selected: 'a' } }),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    session.setQuery('keep');
    session.setCategory('cat');
    session.toggleLabel('one');
    session.setSort('published');
    session.openDetail(ENTRY.name);

    session.selectSource('b');
    await flush();
    expect(session.snapshot()).toMatchObject({
      selected: 'a',
      query: 'keep',
      category: 'cat',
      selectedLabels: ['one'],
      sort: 'published',
    });
    expect(session.snapshot().detailEntry?.name).toBe(ENTRY.name);
    expect(h.invalidations()).toBe(0);
    expect(h.refreshes()).toBe(0);
  });

  it('无选中时新增来源导致选中变化：也走统一重置', async () => {
    let selected: string | null = null;
    let list: readonly DiscoverSourceRow[] = [];
    const writes: Array<Record<string, unknown>> = [];
    const h = discoverHarness({
      readSources: () => Promise.resolve({ ok: true, sources: list, selected }),
      readDiscover: () =>
        Promise.resolve(
          ready({
            state: selected === null ? 'no-source' : 'ready',
            sources: list,
            selected,
            entries: selected === null ? [] : [ENTRY],
          }),
        ),
      writeSources: (body) => {
        writes.push(body);
        if (body['action'] === 'save') {
          selected = 'source-fixed';
          list = [{ ...SOURCE_A, id: 'source-fixed', label: 'New' }];
        }
        return Promise.resolve({ ok: true, value: { selected } });
      },
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    session.setQuery('keep');
    session.setCategory('cat');
    session.toggleLabel('one');
    session.setSort('published');

    session.addSource('https://r.example/market.json');
    await flush();
    expect(writes[0]).toMatchObject({
      action: 'save',
      source: { id: 'source-fixed', kind: 'http', url: 'https://r.example/market.json' },
    });
    expect(session.snapshot()).toMatchObject({
      selected: 'source-fixed',
      query: '',
      category: null,
      selectedLabels: [],
      sort: 'default',
    });
  });
});

describe('discover session：写后协议单一入口', () => {
  it('★ 选中没变：普通来源编辑只重读来源；会改清单内容的动作仍强读清单', async () => {
    const h = discoverHarness({
      writeSources: () => Promise.resolve({ ok: true, value: { selected: 'a' } }),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    h.order.length = 0;

    session.removeSourceById('b');
    await flush();
    expect(h.order).toEqual(['write', 'sources']);

    h.order.length = 0;
    session.enableSource('a');
    await flush();
    expect(h.order).toEqual(['write', 'sources', 'discover']);
  });

  const writes: ReadonlyArray<readonly [string, (session: ReturnType<typeof createDiscoverSession>) => void]> = [
    ['选择来源', (session) => session.selectSource('b')],
    ['新增来源', (session) => session.addSource('https://r.example/market.json')],
    ['移除来源', (session) => session.removeSourceById('b')],
    ['启用来源', (session) => session.enableSource('a')],
    ['只读来源', (session) => session.readOnlySource('a')],
    ['初始化', (session) => session.initialize('main')],
  ];

  for (const [name, write] of writes) {
    it(`★ ${name}：选中变化时按 重置 → 失效 → 重读来源 → 重读清单 → 刷新 同一条时序`, async () => {
      let server = 'a';
      const h = discoverHarness({
        readDiscover: () => Promise.resolve(ready({ selected: server })),
        readSources: () => Promise.resolve(sources(server)),
        writeSources: () => {
          server = 'next';
          return Promise.resolve({ ok: true, value: { selected: 'next', branch: 'main' } });
        },
      });
      const session = createDiscoverSession(h.deps);
      session.activate();
      await flush();
      session.setQuery('keep');
      session.setCategory('cat');
      session.toggleLabel('one');
      session.setSort('published');
      session.openDetail(ENTRY.name);
      h.order.length = 0;

      write(session);
      await flush();
      expect(h.order).toEqual(['write', 'invalidate', 'sources', 'discover', 'refresh']);
      expect(h.invalidations()).toBe(1);
      expect(h.refreshes()).toBe(1);
      expect(session.snapshot()).toMatchObject({
        selected: 'next',
        query: '',
        category: null,
        selectedLabels: [],
        sort: 'default',
        detailEntry: null,
        loading: false,
      });
    });
  }
});

describe('discover session：投影、详情与安装预设', () => {
  it('筛选 / 排序 / 分页 / 详情 / problem / uninitialized / defaultBranch 都在快照里', async () => {
    const entries = Array.from({ length: 51 }, (_, index) => {
      const version = versionOf({ publishTimestamp: 100 + index });
      const base = entryOf(`@a/m${String(index)}`, {
        title: { zh: `模块 ${String(index)}` },
        category: index % 2 === 0 ? 'even' : 'odd',
        labels: index % 2 === 0 ? ['one', 'two'] : ['two'],
        versions: [version],
        latestVersion: version.version,
      });
      return base;
    });
    const h = discoverHarness({
      readSources: () =>
        Promise.resolve({
          ok: true,
          sources: [{ ...SOURCE_A, kind: 'git', path: '/repo' }],
          selected: 'a',
        }),
      readDiscover: () =>
        Promise.resolve(
          ready({
            entries,
            selected: 'a',
            sources: [{ ...SOURCE_A, kind: 'git', path: '/repo' }],
            problem: { kind: 'git-empty', branch: 'dev' },
          }),
        ),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    expect(session.snapshot().shown).toHaveLength(50);
    expect(session.snapshot().total).toBe(51);
    expect(session.snapshot().categories).toEqual(['even', 'odd']);
    expect(session.snapshot().labels).toEqual(['one', 'two']);
    expect(session.snapshot().problem).toEqual({
      id: 'a',
      kind: 'git-empty',
      detail: '',
    });
    expect(session.snapshot().uninitialized).toEqual({ path: '/repo', empty: true });
    expect(session.snapshot().defaultBranch).toBe('dev');

    session.showMore();
    expect(session.snapshot().shown).toHaveLength(51);
    session.setQuery('模块 7');
    expect(session.snapshot().total).toBe(1);
    session.setQuery('');
    session.setCategory('even');
    expect(session.snapshot().total).toBe(26);
    session.setCategory(null);
    session.toggleLabel('one');
    expect(session.snapshot().total).toBe(26);
    session.setSort('published');
    expect(session.snapshot().shown[0]?.name).toBe('@a/m50');
    session.openDetail('@a/m3');
    expect(session.snapshot().detailEntry?.name).toBe('@a/m3');
    session.closeDetail();
    expect(session.snapshot().detailEntry).toBeNull();
  });

  it('★ install 构造带 autoInstall / route / pkg 的 preset 并清 choice / notice；choice 为空不动作', async () => {
    const gitVersion = versionOf({
      version: '2.0.0',
      source: { type: 'git', url: 'https://git.example/repo.git', commit: 'abc123' },
    });
    const entry = entryOf('@a/entry', {
      title: { zh: '甲' },
      description: { zh: '描述', en: 'description' },
      versions: [gitVersion],
      latestVersion: '2.0.0',
    });
    const h = discoverHarness();
    const session = createDiscoverSession(h.deps);
    session.install();
    expect(h.presets).toHaveLength(0);

    session.setChoice({ entry, version: gitVersion });
    session.install('https://override.example/repo.git');
    expect(h.presets).toEqual([
      {
        spec: 'git+https://override.example/repo.git#abc123',
        name: '甲',
        version: '2.0.0',
        description: '描述',
        autoInstall: true,
        route: 'module',
        pkg: '@a/entry',
      },
    ]);
    expect(session.snapshot().choice).toBeNull();
  });

  it('dispose 不改变在飞来源写完成后的失效 / 重读 / 刷新顺序', async () => {
    const pending = deferred<WriteOutcome<unknown>>();
    const events: string[] = [];
    let server = 'a';
    const h = discoverHarness({
      readDiscover: () => {
        events.push('discover');
        return Promise.resolve(ready({ selected: server }));
      },
      readSources: () => {
        events.push('sources');
        return Promise.resolve(sources(server));
      },
      writeSources: () => pending.promise,
      invalidateMarketSource: () => {
        events.push('invalidate');
      },
      refreshMarketSource: async () => {
        events.push('refresh');
      },
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    events.length = 0;
    session.selectSource('b');
    session.dispose();
    server = 'b';
    pending.resolve({ ok: true, value: { selected: 'b' } });
    await flush();
    expect(events).toEqual(['invalidate', 'sources', 'discover', 'refresh']);
  });
});
