import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import type { MarketIndex, MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { GitRunner } from '../git/git-process';
import {
  inferredAuthorOf,
  publishGapsOf,
  publishReadinessOf,
  publishVersionFactsOf,
} from '../publish/publish-readiness';

const SOURCE: MarketSourceConfig = {
  id: 'team',
  label: '团队',
  kind: 'git',
  url: 'https://git.example/market.git',
  policy: 'artifacts-in-repo',
};

function snapshotOf(sources: readonly MarketSourceConfig[], selected: string | null) {
  return { payload: { sources, selected, transports: {} }, readable: true, problems: [], file: '/wb/sources.json' };
}

function indexWithAuthor(author: string): MarketIndex {
  return {
    format: 1,
    plugins: [{ name: '@t/demo', author, versions: [{ version: '1.0.0', source: { type: 'npm' } }] }],
  };
}

function gitOf(replies: Readonly<Record<string, string>>): { run: GitRunner; calls: string[] } {
  const calls: string[] = [];
  const run: GitRunner = async (args) => {
    const key = args.join(' ');
    calls.push(key);
    const stdout = replies[key] ?? '';
    return { exitCode: stdout === '' ? 1 : 0, stdout, stderr: '', timedOut: false };
  };
  return { run, calls };
}

describe('发布就绪：作者来源矩阵', () => {
  const modulesOf = () => [{ unit: 'demo', dir: join('/w', 'demo') }];
  const manifestOf = (author?: string) =>
    JSON.stringify({
      name: '@t/demo',
      version: '1.0.0',
      ...(author === undefined ? {} : { author }),
    });

  it('清单作者优先：不去问市场、同工坊与 git', async () => {
    const git = gitOf({});
    const deps = { modulesOf, readFile: () => manifestOf('Ada <ada@example.com>') };
    expect(await inferredAuthorOf('/w', 'demo', git.run, deps)).toBe('Ada <ada@example.com>');
    expect(git.calls).toEqual([]);
  });

  it('清单没写作者：市场里上次的 author 排第一（盖过同工坊）', async () => {
    const git = gitOf({});
    const deps = {
      modulesOf: () => [
        { unit: 'demo', dir: join('/w', 'demo') },
        { unit: 'sibling', dir: join('/w', 'sibling') },
      ],
      readFile: (file: string) =>
        file === join('/w', 'sibling', 'package.json') ? manifestOf('Sibling') : manifestOf(),
      sourcesOf: () => snapshotOf([SOURCE], 'team'),
      marketOf: () => ({ indexPath: '/wb/idx.json', index: indexWithAuthor('Market Author') }),
    };
    expect(await inferredAuthorOf('/w', 'demo', git.run, deps)).toBe('Market Author');
    expect(git.calls).toEqual([]);
  });

  it('市场没有这个模块：用同工坊里唯一的那个作者', async () => {
    const git = gitOf({});
    const deps = {
      modulesOf: () => [
        { unit: 'demo', dir: join('/w', 'demo') },
        { unit: 'sibling', dir: join('/w', 'sibling') },
      ],
      readFile: (file: string) =>
        file === join('/w', 'sibling', 'package.json') ? manifestOf('Sibling') : manifestOf(),
      sourcesOf: () => snapshotOf([SOURCE], 'team'),
      marketOf: () => ({ indexPath: '/wb/idx.json', index: indexWithAuthor('') }),
    };
    expect(await inferredAuthorOf('/w', 'demo', git.run, deps)).toBe('Sibling');
  });

  it('同工坊作者不唯一：退回本机 git 身份，再退回最近提交作者', async () => {
    const deps = {
      modulesOf: () => [
        { unit: 'demo', dir: join('/w', 'demo') },
        { unit: 'a', dir: join('/w', 'a') },
        { unit: 'b', dir: join('/w', 'b') },
      ],
      readFile: (file: string) =>
        file === join('/w', 'a', 'package.json')
          ? manifestOf('A')
          : file === join('/w', 'b', 'package.json')
            ? manifestOf('B')
            : manifestOf(),
      sourcesOf: () => snapshotOf([], null),
    };
    const configured = gitOf({ 'config user.name': '陈康', 'config user.email': 'kang@example.com' });
    expect(await inferredAuthorOf('/w', 'demo', configured.run, deps)).toBe('陈康 <kang@example.com>');
    const committed = gitOf({ 'log -1 --format=%an <%ae>': '提交的人 <c@example.com>' });
    expect(await inferredAuthorOf('/w', 'demo', committed.run, deps)).toBe('提交的人 <c@example.com>');
  });
});

describe('发布就绪：目标版本矩阵', () => {
  it('没给 version：目标跟着下一版建议走，不产出版本决策', () => {
    expect(publishVersionFactsOf({ localVersion: '1.2.0', nextVersion: '1.2.1', asked: '' })).toMatchObject({
      asked: '',
      decision: undefined,
      target: '1.2.1',
      expected: undefined,
    });
  });

  it('档位按已发布最高与当前版本较高者为基线升一档', () => {
    expect(
      publishVersionFactsOf({ localVersion: '1.4.0', latestPublished: '1.5.0', asked: 'patch' }),
    ).toMatchObject({ decision: { kind: 'resolved', source: 'bump', version: '1.5.1' }, target: '1.5.1', expected: '1.5.1' });
  });

  it('绝对版本：高于已发布且不低于当前才 resolved，否则保留 asked 给调用点报错', () => {
    expect(publishVersionFactsOf({ localVersion: '1.2.0', latestPublished: '2.0.0', asked: '1.5.0' })).toMatchObject({
      decision: { kind: 'not-above-published' },
      target: '1.5.0',
      expected: '1.5.0',
    });
    expect(publishVersionFactsOf({ localVersion: '1.2.0', latestPublished: '2.0.0', asked: '2.1.0' })).toMatchObject({
      decision: { kind: 'resolved', source: 'absolute', version: '2.1.0' },
      target: '2.1.0',
    });
  });

  it('读不到当前版本时档位算不出：target 退回本地版本，expected 缺省', () => {
    expect(publishVersionFactsOf({ localVersion: '', asked: 'minor' })).toMatchObject({
      decision: { kind: 'invalid', source: 'bump' },
      target: '',
      expected: undefined,
    });
  });
});

describe('发布就绪：缺口矩阵', () => {
  const base = { target: 'market', gatesOn: true, category: '', acceptance: undefined } as const;

  it('四类缺口按固定顺序给出：gate / category / changelog / acceptance', () => {
    expect(
      publishGapsOf({ ...base, changelog: { version: '1.0.0', missing: true } }),
    ).toEqual([
      { kind: 'gate' },
      { kind: 'category' },
      { kind: 'changelog', version: '1.0.0' },
      { kind: 'acceptance', state: 'missing', checked: 0, total: 0 },
    ]);
  });

  it('非市场出口不查分类；门禁关着不查 gate；已有更新日志不算缺口', () => {
    expect(
      publishGapsOf({
        target: 'team',
        gatesOn: false,
        category: '',
        changelog: { version: '1.0.0', text: '## 1.0.0' },
        acceptance: { checked: 2, total: 2 },
      }),
    ).toEqual([]);
  });

  it('验收三态：空清单 / 未勾完 / 已勾完', () => {
    expect(
      publishGapsOf({ target: 'team', gatesOn: false, acceptance: { checked: 0, total: 0 } }),
    ).toEqual([{ kind: 'acceptance', state: 'empty', checked: 0, total: 0 }]);
    expect(
      publishGapsOf({ target: 'team', gatesOn: false, acceptance: { checked: 1, total: 3 } }),
    ).toEqual([{ kind: 'acceptance', state: 'incomplete', checked: 1, total: 3 }]);
    expect(publishGapsOf({ target: 'team', gatesOn: false, acceptance: { checked: 3, total: 3 } })).toEqual([]);
  });
});

describe('就绪查询：假文件 / 假市场事实喂进去一份结论', () => {
  const deps = {
    modulesOf: () => [{ unit: 'demo', dir: join('/w', 'demo') }],
    readFile: (file: string) =>
      file === join('/w', 'demo', 'package.json')
        ? JSON.stringify({
            name: '@t/demo',
            version: '1.2.0',
            author: 'Ada',
            publishConfig: { registry: 'https://r.example/' },
            dsh: { workbench: { market: { labels: ['交付', '看板'], category: '任务与协作' } } },
          })
        : file === join('/w', 'demo', 'CHANGELOG.md')
          ? '# 更新日志\n\n## 1.2.0\n- 已有条目\n'
          : undefined,
    fileExists: () => false,
    designOf: () => ({ acceptance: [{ checked: true }, { checked: false }], acceptedAt: '2026-12-01' }),
    sourcesOf: () => snapshotOf([], null),
  };

  it('作者 / 版本 / 标签 / 分类 / 验收 / 更新日志 / 仓库都收在一份结论里', () => {
    const readiness = publishReadinessOf({ root: '/w', unit: 'demo', version: 'minor' }, deps);
    expect(readiness).toMatchObject({
      name: '@t/demo',
      registry: 'https://r.example/',
      labels: ['交付', '看板'],
      category: '任务与协作',
      author: 'Ada',
      acceptance: { checked: 1, total: 2, acceptedAt: '2026-12-01' },
      changelog: { version: '1.3.0', missing: true },
      version: { localVersion: '1.2.0', asked: 'minor', target: '1.3.0' },
    });
  });

  it('给了 changelogNote：更新日志结论带 pending 与将要写入的那一段', () => {
    const readiness = publishReadinessOf(
      { root: '/w', unit: 'demo', version: '1.3.0', changelog: '一条', changelogType: 'fixed' },
      deps,
    );
    expect(readiness?.changelog).toMatchObject({ version: '1.3.0', pending: true });
    expect(readiness?.changelog.text).toContain('一条');
  });

  it('没有模块 / 清单读不动 / 缺名或版本 → null', () => {
    expect(publishReadinessOf({ root: '/w', unit: 'nope' }, deps)).toBeNull();
    expect(publishReadinessOf({ root: null, unit: 'demo' }, deps)).toBeNull();
    expect(
      publishReadinessOf({ root: '/w', unit: 'demo' }, { ...deps, readFile: () => undefined }),
    ).toBeNull();
    expect(
      publishReadinessOf(
        { root: '/w', unit: 'demo' },
        { ...deps, readFile: () => JSON.stringify({ name: '@t/demo' }) },
      ),
    ).toBeNull();
  });
});
