import { describe, expect, it } from 'vitest';
import type { DiscoverEntry, DiscoverSourceRow, DiscoverVersionRow } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketAddTask } from '../../rightbar/market-state/market-add-task';
import { entryPendingOf, installingEntryOf } from '../discover/discover-rows';
import {
  filterEntries,
  latestOfferOf,
  latestVersionOf,
  offerOf,
  publishDateText,
  SOURCE_FACT_LABEL_KEYS,
  sortEntries,
  sourceFromUrl,
  sourceFactRowsOf,
  sourceFactsOf,
  sourceLabelsOf,
  sourceStateOf,
  unfiltered,
  versionFlagsOf,
  visibleEntries,
} from '../discover/discover-view';

function version(overrides: Partial<DiscoverVersionRow> = {}): DiscoverVersionRow {
  return {
    version: '1.0.0',
    source: { type: 'npm' },
    compat: 'ok',
    install: 'not-installed',
    prerelease: false,
    ...overrides,
  };
}

function entry(overrides: Partial<DiscoverEntry> = {}): DiscoverEntry {
  const versions = overrides.versions ?? [version()];
  return {
    name: '@a/module-alpha',
    title: { zh: '阿尔法', en: 'Alpha' },
    description: { zh: '一个模块', en: 'a module' },
    author: 'ada',
    labels: ['workbench'],
    versions,
    latestVersion: versions[0]?.version,
    ...overrides,
  };
}

describe('发现页的纯展示逻辑', () => {
  it('搜索命中名称、标题、描述、作者与标签', () => {
    const alpha = entry();
    const beta = entry({ name: '@a/module-beta', title: { zh: '贝塔' }, labels: ['data'] });
    const state = { query: '', category: null, labels: [] };
    expect(filterEntries([alpha, beta], { ...state, query: 'ada' }, 'zh')).toEqual([alpha, beta]);
    expect(filterEntries([alpha, beta], { ...state, query: '贝塔' }, 'zh')).toEqual([beta]);
    expect(filterEntries([alpha, beta], { ...state, query: 'data' }, 'zh')).toEqual([beta]);
    expect(filterEntries([alpha, beta], { ...state, query: 'nope' }, 'zh')).toEqual([]);
  });

  it('分类单选、标签全部命中（多选是 AND）', () => {
    const one = entry({ labels: ['workbench', 'data'] });
    const two = entry({ name: '@a/other', labels: ['workbench'] });
    const base = { query: '', category: null, labels: [] };
    expect(filterEntries([one, two], { ...base, labels: ['workbench', 'data'] }, 'zh')).toEqual([one]);
    expect(filterEntries([one, two], { ...base, category: 'workbench' }, 'zh')).toEqual([]);
    expect(filterEntries([one, two], { ...base, labels: ['workbench'] }, 'zh')).toEqual([one, two]);
  });

  it('排序：默认保序、发布时间取最新版本', () => {
    const alpha = entry({ name: '@a/alpha', title: { zh: '阿尔法' } });
    const beta = entry({
      name: '@a/beta',
      title: { zh: '贝塔' },
      versions: [version({ version: '2.0.0', publishTimestamp: 200 })],
    });
    const older = entry({
      name: '@a/older',
      title: { zh: '更早' },
      versions: [version({ version: '1.0.0', publishTimestamp: 100 })],
    });
    const list = [older, beta, alpha];
    expect(sortEntries(list, 'default')).toEqual(list);
    expect(sortEntries(list, 'published').map((one) => one.name)).toEqual(['@a/beta', '@a/older', '@a/alpha']);
  });

  it('分页只截断，不重排', () => {
    const list = [1, 2, 3, 4].map((n) => entry({ name: `@a/m${String(n)}` }));
    expect(visibleEntries(list, 2)).toEqual(list.slice(0, 2));
    expect(visibleEntries(list, 50)).toEqual(list);
  });

  it('版本标记：推荐 / 预发布 / 已装 / 不兼容 / 未验证', () => {
    const latest = version({ version: '2.0.0-beta.1', compat: 'incompatible', install: 'installed', prerelease: true });
    expect(versionFlagsOf(latest, latest)).toEqual({
      recommended: true,
      prerelease: true,
      installed: true,
      incompatible: true,
      unknown: false,
    });
    const stable = version({ version: '1.0.0', compat: 'unknown' });
    expect(versionFlagsOf(stable, latest)).toEqual({
      recommended: false,
      prerelease: false,
      installed: false,
      incompatible: false,
      unknown: true,
    });
  });

  it('预发布标记只读宿主填的 prerelease 事实，不按版本字符串猜', () => {
    expect(versionFlagsOf(version({ version: '1.2.0-beta.0', prerelease: false }), undefined).prerelease).toBe(false);
    expect(versionFlagsOf(version({ version: '1.2.0', prerelease: true }), undefined).prerelease).toBe(true);
  });

  it('latestVersion 指的那个才是「最新」：列表里更高的预发布不算', () => {
    const hidden = entry({
      versions: [
        version({ version: '1.9.0-alpha.0', publishTimestamp: 300 }),
        version({ version: '1.8.0', publishTimestamp: 100 }),
      ],
      latestVersion: '1.8.0',
    });
    expect(latestVersionOf(hidden)?.version).toBe('1.8.0');
    expect(latestVersionOf({ ...hidden, latestVersion: undefined })).toBeUndefined();
    expect(latestVersionOf({ ...hidden, latestVersion: '1.9.0-alpha.0' })?.version).toBe('1.9.0-alpha.0');
  });

  it('排序按可见最新版的发布时间，不看被隐藏的预发布', () => {
    const hiddenAlpha = entry({
      name: '@a/hidden',
      versions: [
        version({ version: '1.9.0-alpha.0', publishTimestamp: 300 }),
        version({ version: '1.8.0', publishTimestamp: 100 }),
      ],
      latestVersion: '1.8.0',
    });
    const newer = entry({
      name: '@a/newer',
      latestVersion: '1.0.0',
      versions: [version({ version: '1.0.0', publishTimestamp: 200 })],
    });
    expect(sortEntries([hiddenAlpha, newer], 'published').map((one) => one.name)).toEqual(['@a/newer', '@a/hidden']);
  });

  it('来源事实：npm 给包名与注册表，git 给仓库、完整 commit 与目录', () => {
    expect(sourceFactsOf('@a/b', version())).toEqual([{ kind: 'package', value: '@a/b' }]);
    expect(sourceFactsOf('@a/b', version({ source: { type: 'npm', registry: 'https://r.example/' } }))).toEqual([
      { kind: 'package', value: '@a/b' },
      { kind: 'registry', value: 'https://r.example/' },
    ]);
    expect(
      sourceFactsOf('@a/b', version({ source: { type: 'git', url: 'ssh://git/r.git', commit: 'a'.repeat(40) } })),
    ).toEqual([
      { kind: 'repository', value: 'ssh://git/r.git' },
      { kind: 'commit', value: 'a'.repeat(40) },
    ]);
    expect(
      sourceFactsOf(
        '@a/b',
        version({ source: { type: 'git', url: 'ssh://git/r.git', commit: 'b'.repeat(40), path: 'packages/b' } }),
      ),
    ).toContainEqual({ kind: 'directory', value: 'packages/b' });
  });

  it('★ 5 种来源事实各有标签 key，行投影保持顺序与值', () => {
    expect(SOURCE_FACT_LABEL_KEYS).toEqual({
      package: 'panels.discover.factPackage',
      registry: 'panels.discover.factRegistry',
      repository: 'panels.discover.factRepository',
      commit: 'panels.discover.factCommit',
      directory: 'panels.discover.factDirectory',
    });
    expect(new Set(Object.values(SOURCE_FACT_LABEL_KEYS)).size).toBe(5);
    expect(sourceFactRowsOf('@a/b', version())).toEqual([
      { kind: 'package', labelKey: 'panels.discover.factPackage', value: '@a/b' },
    ]);
    expect(
      sourceFactRowsOf('@a/b', version({ source: { type: 'npm', registry: 'https://r.example/' } })),
    ).toEqual([
      { kind: 'package', labelKey: 'panels.discover.factPackage', value: '@a/b' },
      { kind: 'registry', labelKey: 'panels.discover.factRegistry', value: 'https://r.example/' },
    ]);
    const git = version({
      source: { type: 'git', url: 'ssh://git/r.git', commit: 'b'.repeat(40), path: 'packages/b' },
    });
    expect(sourceFactRowsOf('@a/b', git)).toEqual([
      { kind: 'repository', labelKey: 'panels.discover.factRepository', value: 'ssh://git/r.git' },
      { kind: 'commit', labelKey: 'panels.discover.factCommit', value: 'b'.repeat(40) },
      { kind: 'directory', labelKey: 'panels.discover.factDirectory', value: 'packages/b' },
    ]);
  });

  it('★ omit 显式过滤 repository，其余来源事实顺序不变', () => {
    const git = version({
      source: { type: 'git', url: 'ssh://git/r.git', commit: 'b'.repeat(40), path: 'packages/b' },
    });
    expect(sourceFactRowsOf('@a/b', git, { omit: ['repository'] })).toEqual([
      { kind: 'commit', labelKey: 'panels.discover.factCommit', value: 'b'.repeat(40) },
      { kind: 'directory', labelKey: 'panels.discover.factDirectory', value: 'packages/b' },
    ]);
    expect(sourceFactRowsOf('@a/b', git, { omit: ['directory'] }).map((row) => row.kind)).toEqual([
      'repository',
      'commit',
    ]);
  });

  it('发布时间按语言格式化；秒级时间戳；没有就不显示', () => {
    expect(publishDateText(undefined, 'en-US')).toBe('');
    expect(publishDateText(0, 'en-US')).toBe('Jan 1, 1970');
  });

  it('索引源地址：http(s) 与 git；带凭据或片段拒绝', () => {
    expect(sourceFromUrl('https://r.example/market.json')).toEqual({
      ok: true,
      source: { id: '', label: 'r.example', kind: 'http', url: 'https://r.example/market.json' },
    });
    expect(sourceFromUrl('https://r.example/market.git/')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'https://r.example/market.git' },
    });
    expect(sourceFromUrl('https://git.example/team/group/market-test.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market-test', kind: 'git', url: 'https://git.example/team/group/market-test.git' },
    });
    expect(sourceFromUrl('git@git.example:wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'git@git.example:wb/market.git' },
    });
    expect(sourceFromUrl('ssh://git@git.example/wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'ssh://git@git.example/wb/market.git' },
    });
    expect(sourceFromUrl('ssh://user:pass@git.example/wb/market.git')).toEqual({ ok: false });
    expect(sourceFromUrl('https://user:pass@r.example/market.json')).toEqual({ ok: false });
    expect(sourceFromUrl('https://token@r.example/market.json')).toEqual({ ok: false });
    expect(sourceFromUrl('https://r.example/market.json#v2')).toEqual({ ok: false });
    expect(sourceFromUrl('ftp://r.example/market.json')).toEqual({ ok: false });
  });

  it('“未筛选”只认空查询、无分类、无标签', () => {
    expect(unfiltered({ query: '  ', category: null, labels: [] })).toBe(true);
    expect(unfiltered({ query: 'x', category: null, labels: [] })).toBe(false);
    expect(unfiltered({ query: '', category: 'workbench', labels: [] })).toBe(false);
    expect(unfiltered({ query: '', category: null, labels: ['demo'] })).toBe(false);
  });

  it('索引源显示名：同主机不同路径用末段区分，同名仓库用传输区分，唯一名保持原样', () => {
    const sources: readonly DiscoverSourceRow[] = [
      { id: 'a', label: 'r.example', kind: 'http', url: 'https://r.example/market.json', writable: false },
      { id: 'b', label: 'r.example', kind: 'http', url: 'https://r.example/other.json', writable: false },
      { id: 'c', label: 'repo', kind: 'git', url: 'git@git.example:wb/repo.git', writable: null },
      { id: 'd', label: 'mirror', kind: 'git', url: 'git@git.example:wb/mirror.git', writable: null },
      { id: 'e', label: 'mirror', kind: 'git', url: 'https://git.example/wb/mirror.git', writable: null },
    ];
    const labels = sourceLabelsOf(sources);
    expect(labels.get('a')).toBe('market.json · r.example');
    expect(labels.get('b')).toBe('other.json · r.example');
    expect(labels.get('c')).toBe('repo');
    expect(labels.get('d')).toBe('ssh · mirror');
    expect(labels.get('e')).toBe('https · mirror');
  });

  it('索引源状态：只有可发布与只读两种；http、没写过、catalog-only 都是只读', () => {
    const row = (overrides: Partial<DiscoverSourceRow>): DiscoverSourceRow => ({
      id: 's',
      label: 'repo',
      kind: 'git',
      url: 'https://git.example/wb/repo.git',
      writable: null,
      ...overrides,
    });
    expect(sourceStateOf(row({ kind: 'http', url: 'https://r.example/market.json', writable: false }))).toBe(
      'read-only',
    );
    expect(sourceStateOf(row({ policy: 'artifacts-in-repo' }))).toBe('writable');
    expect(sourceStateOf(row({ policy: 'catalog-only' }))).toBe('read-only');
    expect(sourceStateOf(row({}))).toBe('read-only');
  });
});

describe('发现页入口的进行中状态', () => {
  const task = (overrides: Partial<MarketAddTask> = {}): MarketAddTask =>
    ({
      requestId: 'r1',
      spec: 'git+ssh://git@host/repo.git#abc&path:/artifacts/@a/module-alpha',
      pkg: '@a/module-alpha',
      phase: 'installing',
      since: 1,
      outcome: null,
      failure: null,
      late: null,
      ...overrides,
    }) as MarketAddTask;

  it('同一模块安装中 → 入口显示进行中', () => {
    expect(installingEntryOf(task(), '@a/module-alpha')).toBe(true);
    expect(installingEntryOf(task({ pkg: undefined }), '@a/module-alpha')).toBe(true);
  });

  it('别的模块、已落定或没有任务 → 不抢入口状态', () => {
    expect(installingEntryOf(task({ pkg: '@a/module-beta' }), '@a/module-alpha')).toBe(false);
    expect(installingEntryOf(task({ phase: 'settled' }), '@a/module-alpha')).toBe(false);
    expect(installingEntryOf(null, '@a/module-alpha')).toBe(false);
  });

  it('行上动作在跑时，发现页同一模块也显示进行中', () => {
    const pending = {
      id: 'module-alpha',
      action: 'update',
      pkg: '@a/module-alpha',
    } as const;
    expect(entryPendingOf(pending, '@a/module-alpha')).toBe(pending);
    expect(entryPendingOf({ ...pending, id: 'other', pkg: '@a/module-beta' }, '@a/module-alpha')).toBeNull();
    expect(entryPendingOf(null, '@a/module-alpha')).toBeNull();
  });
});

describe('发现页版本 offer：一版能不能装、按钮去哪', () => {
  it('★ 未装且兼容 → 可装，动作是 install', () => {
    const latest = version({ version: '2.0.0' });
    expect(offerOf(entry(), latest, latest)).toEqual({
      flags: { recommended: true, prerelease: false, installed: false, incompatible: false, unknown: false },
      current: false,
      offered: true,
      blocked: null,
      action: 'install',
    });
  });

  it('未验证兼容性不挡安装，只在 flags 里标 unknown', () => {
    const latest = version({ version: '2.0.0', compat: 'unknown' });
    const offer = offerOf(entry(), latest, latest);
    expect(offer.action).toBe('install');
    expect(offer.offered).toBe(true);
    expect(offer.flags.unknown).toBe(true);
    expect(offer.blocked).toBeNull();
  });

  it('不兼容 → 动作 blocked，原因 incompatible，不出现在可装列表', () => {
    const latest = version({ version: '2.0.0', compat: 'incompatible' });
    const offer = offerOf(entry(), latest, latest);
    expect(offer.action).toBe('blocked');
    expect(offer.blocked).toBe('incompatible');
    expect(offer.offered).toBe(false);
    expect(offer.flags.incompatible).toBe(true);
  });

  it('已装 → 动作 installed，版本行不再提供安装', () => {
    const latest = version({ version: '2.0.0', install: 'installed' });
    const offer = offerOf(entry({ installedVersion: '2.0.0' }), latest, latest);
    expect(offer.action).toBe('installed');
    expect(offer.flags.installed).toBe(true);
    expect(offer.current).toBe(true);
    expect(offer.offered).toBe(false);
  });

  it('有新版 → 卡片动作 update（已装优先于不兼容，与旧按钮分支同序）', () => {
    const update = version({ version: '2.0.0', install: 'update-available' });
    expect(offerOf(entry({ installedVersion: '1.0.0' }), update, update)).toMatchObject({
      action: 'update',
      offered: true,
      current: false,
      blocked: null,
    });
    const updateIncompatible = version({ version: '2.0.0', install: 'update-available', compat: 'incompatible' });
    expect(offerOf(entry(), updateIncompatible, updateIncompatible)).toMatchObject({
      action: 'update',
      blocked: 'incompatible',
      offered: false,
    });
    const installedIncompatible = version({ version: '2.0.0', install: 'installed', compat: 'incompatible' });
    expect(offerOf(entry(), installedIncompatible, installedIncompatible)).toMatchObject({
      action: 'installed',
      blocked: 'incompatible',
    });
  });

  it('已装版本不是这一版 → current 为假，别的版本照常可装', () => {
    const older = version({ version: '1.0.0' });
    const installed = entry({ installedVersion: '1.0.0', versions: [version({ version: '2.0.0', install: 'update-available' }), older] });
    const latest = latestVersionOf(installed);
    expect(offerOf(installed, older, latest)).toMatchObject({ current: true, offered: false, action: 'install' });
    expect(offerOf(installed, version({ version: '1.0.0' }), latest)).toMatchObject({ current: true, offered: false });
  });

  it('不同已装版本（different-version）仍按未装处理，可装', () => {
    const latest = version({ version: '2.0.0', install: 'different-version' });
    expect(offerOf(entry({ installedVersion: '1.0.0' }), latest, latest)).toMatchObject({
      action: 'install',
      offered: true,
      current: false,
    });
  });

  it('latestOfferOf 返回最新一版与它的 offer；没有最新版本 → undefined', () => {
    const first = version({ version: '2.0.0', install: 'update-available' });
    const second = version({ version: '3.0.0-beta.0', compat: 'incompatible', prerelease: true });
    const target = entry({ installedVersion: '1.0.0', versions: [first] });
    expect(latestOfferOf(target)).toEqual({ version: first, ...offerOf(target, first, first) });
    expect(latestOfferOf(target)?.flags.recommended).toBe(true);
    const pinned = entry({ versions: [second, first], latestVersion: '3.0.0-beta.0' });
    expect(latestOfferOf(pinned)).toMatchObject({ version: second, action: 'blocked', blocked: 'incompatible' });
    expect(latestOfferOf({ ...pinned, latestVersion: undefined })).toBeUndefined();
  });
});
