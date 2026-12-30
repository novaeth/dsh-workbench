import { describe, expect, it } from 'vitest';
import type { MarketIndex, MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { ProfileModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { IndexRead } from '@/shared/api/host/market/market-index-fetch';
import { compareVersions } from '@dsh-workbench/shared/host-internal/runtime';
import {
  installedFromIndexes as installedFromIndexesOf,
  marketInstalledPortsOf,
  type InstalledIndexInput,
} from '../market-transaction/market-installed';

const source = (id: string, url = 'https://host/org/repo.git'): MarketSourceConfig => ({
  id,
  label: id,
  kind: 'git',
  url,
  ref: 'main',
});

function indexOf(entries: readonly { name: string; version: string; url?: string }[]): MarketIndex {
  return {
    format: 1,
    plugins: entries.map((entry) => ({
      name: entry.name,
      versions: [
        {
          version: entry.version,
          source: {
            type: 'git',
            url: entry.url ?? 'https://host/org/repo.git',
            commit: 'a'.repeat(40),
            path: `packages/${entry.name}`,
          },
        },
      ],
    })),
  };
}

function moduleOf(pkg: string, version: string, unit = pkg): ProfileModule {
  return { pkg, unit, version };
}

const newer = (latest: string, installed: string): boolean =>
  latest.localeCompare(installed, undefined, { numeric: true }) > 0;

const semverNewer = (latest: string, installed: string): boolean => (compareVersions(latest, installed) ?? 0) > 0;

const installedFromIndexes = (
  options: Omit<InstalledIndexInput, 'readPrereleaseChannels'> & {
    readPrereleaseChannels?: InstalledIndexInput['readPrereleaseChannels'];
  },
) =>
  installedFromIndexesOf({
    ...options,
    readPrereleaseChannels: options.readPrereleaseChannels ?? (() => []),
  });

const SPEC_HTTPS = 'git+https://host/org/repo.git#' + 'a'.repeat(40) + '&path:/packages/@t/a';
const SPEC_SSH = 'git+ssh://git@host/org/repo.git#' + 'a'.repeat(40) + '&path:/packages/@t/a';

function probeOf(table: Readonly<Record<string, 'ok' | 'auth' | 'unreachable'>>): {
  readonly probe: (url: string) => Promise<'ok' | 'auth' | 'unreachable'>;
  readonly calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    probe: (url) => {
      calls.push(url);
      return Promise.resolve(table[url] ?? 'unreachable');
    },
  };
}

const gitUrlOf = (row: { readonly source: { readonly type: string; readonly url?: string } } | undefined): string =>
  row !== undefined && row.source.type === 'git' ? (row.source.url ?? '') : '';

describe('已安装页问索引：谁有新版本', () => {
  it('★ 市场条目声明是工作台模块 → 行上带 route=module；没声明的不带', async () => {
    const sourceOf = {
      type: 'git' as const,
      url: 'https://host/org/repo.git',
      commit: 'a'.repeat(40),
      path: 'packages/@t/a',
    };
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => ({
        format: 1,
        plugins: [
          { name: '@t/a', metadata: { workbench: true }, versions: [{ version: '1.2.0', source: sourceOf }] },
          { name: '@t/b', versions: [{ version: '1.2.0', source: sourceOf }] },
        ],
      }),
      modules: [moduleOf('@t/a', '1.1.0', 'a'), moduleOf('@t/b', '1.1.0', 'b')],
      dependencyOf: () => undefined,
      isNewer: newer,
    });
    expect(rows.find((row) => row.pkg === '@t/a')?.route).toBe('module');
    expect(rows.find((row) => row.pkg === '@t/b')?.route).toBeUndefined();
  });

  it('★ 只靠 label 或 category 认出的工作台条目，已装行同样带 route=module', async () => {
    const sourceOf = {
      type: 'git' as const,
      url: 'https://host/org/repo.git',
      commit: 'a'.repeat(40),
      path: 'packages/@t/a',
    };
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => ({
        format: 1,
        plugins: [
          { name: '@t/label', metadata: { labels: ['workbench'] }, versions: [{ version: '1.2.0', source: sourceOf }] },
          { name: '@t/category', metadata: { category: 'workbench' }, versions: [{ version: '1.2.0', source: sourceOf }] },
          {
            name: '@t/other',
            metadata: { category: 'workbench', labels: ['other'] },
            versions: [{ version: '1.2.0', source: sourceOf }],
          },
        ],
      }),
      modules: [
        moduleOf('@t/label', '1.1.0', 'label'),
        moduleOf('@t/category', '1.1.0', 'category'),
        moduleOf('@t/other', '1.1.0', 'other'),
      ],
      dependencyOf: () => undefined,
      isNewer: newer,
    });
    expect(rows.find((row) => row.pkg === '@t/label')?.route).toBe('module');
    expect(rows.find((row) => row.pkg === '@t/category')?.route).toBe('module');
    expect(rows.find((row) => row.pkg === '@t/other')?.route).toBeUndefined();
  });


  it('★ 索引里有更高的版本才算一条；传输按「当初装它那种」先试，通了就不再多探', async () => {
    const fake = probeOf({ 'ssh://git@host/org/repo.git': 'ok' });
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => indexOf([{ name: '@t/a', version: '1.2.0' }]),
      modules: [moduleOf('@t/a', '1.1.0', 'a')],
      dependencyOf: () => SPEC_SSH,
      isNewer: newer,
      probe: fake.probe,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pkg: '@t/a', unit: 'a', version: '1.2.0', sourceId: 's1' });
    expect(gitUrlOf(rows[0])).toBe('ssh://git@host/org/repo.git');
    expect(fake.calls).toEqual(['ssh://git@host/org/repo.git']);
  });

  it('★ 上次成功的那种优先：哪怕当初是用另一种装的', async () => {
    const fake = probeOf({
      'https://host/org/repo.git': 'ok',
      'ssh://git@host/org/repo.git': 'ok',
    });
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => indexOf([{ name: '@t/a', version: '1.2.0' }]),
      modules: [moduleOf('@t/a', '1.0.0')],
      dependencyOf: () => SPEC_SSH,
      isNewer: newer,
      probe: fake.probe,
      preferred: (host) => (host === 'host' ? 'https' : undefined),
    });
    expect(gitUrlOf(rows[0])).toBe('https://host/org/repo.git');
    expect(fake.calls).toEqual(['https://host/org/repo.git']);
  });

  it('★ 装它那种现在不通了（凭证没了）→ 换另一种试，别把死地址塞给 pnpm', async () => {
    const fake = probeOf({
      'https://host/org/repo.git': 'auth',
      'ssh://git@host/org/repo.git': 'ok',
    });
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => indexOf([{ name: '@t/a', version: '1.2.0' }]),
      modules: [moduleOf('@t/a', '1.0.0')],
      dependencyOf: () => SPEC_HTTPS,
      isNewer: newer,
      probe: fake.probe,
    });
    expect(gitUrlOf(rows[0])).toBe('ssh://git@host/org/repo.git');
    expect(fake.calls[0]).toBe('https://host/org/repo.git');
  });

  it('两种都读不到就退回原来那种（让更新自己去报那句话）', async () => {
    const fake = probeOf({
      'https://host/org/repo.git': 'auth',
      'ssh://git@host/org/repo.git': 'unreachable',
    });
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => indexOf([{ name: '@t/a', version: '1.2.0' }]),
      modules: [moduleOf('@t/a', '1.0.0')],
      dependencyOf: () => SPEC_HTTPS,
      isNewer: newer,
      probe: fake.probe,
    });
    expect(gitUrlOf(rows[0])).toBe('https://host/org/repo.git');
  });

  it('没有探测能力时不动地址（发布者怎么写就用什么）', async () => {
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => indexOf([{ name: '@t/a', version: '1.2.0', url: 'ssh://git@host/org/repo.git' }]),
      modules: [moduleOf('@t/a', '1.0.0')],
      dependencyOf: () => SPEC_HTTPS,
      isNewer: newer,
    });
    expect(gitUrlOf(rows[0])).toBe('ssh://git@host/org/repo.git');
  });

  it('一样新 / 更旧 / 没缓存 / 索引里没有，都不冒出来', async () => {
    const rows = await installedFromIndexes({
      sources: [source('s1'), source('s2')],
      cached: (one) =>
        one.id === 's1'
          ? indexOf([
              { name: '@t/a', version: '1.2.0' },
              { name: '@t/b', version: '1.9.0' },
            ])
          : undefined,
      modules: [moduleOf('@t/a', '1.2.0'), moduleOf('@t/b', '2.0.0'), moduleOf('@t/c', '1.0.0')],
      dependencyOf: () => undefined,
      isNewer: newer,
    });
    expect(rows).toEqual([]);
  });

  it('★ 已安装检查按预发布通道选最新：空通道不因 alpha 提示更新，开 alpha 才提示', async () => {
    const index: MarketIndex = {
      format: 1,
      plugins: [
        {
          name: '@t/a',
          versions: [
            { version: '1.9.0-alpha.0', source: { type: 'npm' } },
            { version: '1.8.0', source: { type: 'npm' } },
          ],
        },
      ],
    };
    const base = {
      sources: [source('s1')],
      cached: () => index,
      modules: [moduleOf('@t/a', '1.8.0', 'a')],
      dependencyOf: () => undefined,
      isNewer: semverNewer,
    };
    expect(await installedFromIndexes(base)).toEqual([]);
    const opened = await installedFromIndexes({ ...base, readPrereleaseChannels: () => ['alpha'] });
    expect(opened).toHaveLength(1);
    expect(opened[0]?.version).toBe('1.9.0-alpha.0');
    const installedAlpha = await installedFromIndexes({
      ...base,
      modules: [moduleOf('@t/a', '1.9.0-alpha.1', 'a')],
      readPrereleaseChannels: () => [],
    });
    expect(installedAlpha).toEqual([]);
  });

  it('同核正式版发布后按 semver 排在预发布之上', async () => {
    const index: MarketIndex = {
      format: 1,
      plugins: [
        {
          name: '@t/a',
          versions: [
            { version: '1.9.0', source: { type: 'npm' } },
            { version: '1.9.0-alpha.0', source: { type: 'npm' } },
          ],
        },
      ],
    };
    const rows = await installedFromIndexes({
      sources: [source('s1')],
      cached: () => index,
      modules: [moduleOf('@t/a', '1.9.0-alpha.0', 'a')],
      dependencyOf: () => undefined,
      isNewer: semverNewer,
      readPrereleaseChannels: () => ['alpha'],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.version).toBe('1.9.0');
  });

});

describe('刷新模块来源：只问当前模块来源', () => {
  const ok = (): IndexRead => ({ ok: true, index: indexOf([]), fetchedAt: 1 });

  it('★ 只刷新当前模块来源，未选中模块来源有错也不碰', async () => {
    const sources = [source('s1'), source('s2')];
    let selected: string | null = 's2';
    const calls: string[] = [];
    const ports = marketInstalledPortsOf({
      sources: { read: () => ({ sources, selected, transports: {} }) },
      index: {
        read: async (one, options) => {
          calls.push(`${one.id}:${options?.force === true ? 'force' : 'ttl'}`);
          if (one.id === 's1') {
            return { ok: false, problem: { kind: 'git-network', detail: 's1 down' } };
          }
          return ok();
        },
      },
      snapshot: { installed: async () => [] },
    });

    await expect(ports.refresh({ check: true, force: false })).resolves.toBeUndefined();
    expect(calls).toEqual(['s2:ttl']);
    calls.length = 0;
    await expect(ports.refresh({ check: true, force: true })).resolves.toBeUndefined();
    expect(calls).toEqual(['s2:force']);
    selected = 's1';
    calls.length = 0;
    await expect(ports.refresh({ check: true, force: false })).resolves.toEqual({
      kind: 'git-network',
      detail: 's1 down',
    });
    expect(calls).toEqual(['s1:ttl']);
  });

  it('没有当前模块来源时不读任何索引，也没有模块来源问题', async () => {
    const calls: string[] = [];
    const ports = marketInstalledPortsOf({
      sources: { read: () => ({ sources: [source('s1')], selected: null, transports: {} }) },
      index: {
        read: async (one) => {
          calls.push(one.id);
          return ok();
        },
      },
      snapshot: { installed: async () => [] },
    });

    await expect(ports.refresh({ check: true, force: true })).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('当前模块来源自己失败时返回它的问题', async () => {
    const problem = { kind: 'git-network' as const, detail: 's2 down' };
    const ports = marketInstalledPortsOf({
      sources: { read: () => ({ sources: [source('s1'), source('s2')], selected: 's2', transports: {} }) },
      index: { read: async () => ({ ok: false, problem }) },
      snapshot: { installed: async () => [] },
    });

    await expect(ports.refresh({ check: true, force: false })).resolves.toEqual(problem);
  });
});
