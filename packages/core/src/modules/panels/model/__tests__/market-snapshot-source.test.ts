import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareVersions } from '@dsh-workbench/shared/host-internal/runtime';
import { setUserRegistry } from '@dsh-workbench/shared/host-internal/supply';
import type { MarketIndex, MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import { createMarketSnapshotSource } from '../market-transaction/market-snapshot-source';

const sourceOf = (id: string): MarketSourceConfig => ({
  id,
  label: id,
  kind: 'git',
  url: 'https://host/org/repo.git',
  ref: 'main',
});

function indexOf(version: string): MarketIndex {
  return {
    format: 1,
    plugins: [
      {
        name: 'pkg-a',
        versions: [
          {
            version,
            source: {
              type: 'git',
              url: 'https://host/org/repo.git',
              commit: 'a'.repeat(40),
              path: 'packages/pkg-a',
            },
          },
        ],
      },
    ],
  };
}

const deps = {
  profileDir: null,
  modules: () => [{ pkg: 'pkg-a', unit: 'a', version: '1.0.0' }],
  readWorkbench: () => ({ pkg: '@dsh-workbench/core', installed: '1.6.2' }),
  readSources: () => ({ sources: [], selected: null, transports: {} }),
  cached: () => undefined,
  dependencyOf: () => undefined,
  isNewer: () => false,
  preferred: () => undefined,
  probeGit: async () => 'ok' as const,
  probeUnit: async () => ({ unit: 'a', status: 'ok' as const, needs: [] }),
  plugins: () => [{ pkg: '@p/hello', name: 'hello' }],
  selfUpdate: () => null,
  readPrereleaseChannels: (): readonly string[] => [],
};

describe('市场 snapshot 事实源', () => {
  it('把已装、版本、插件、工作台、能力收成一份 facts', async () => {
    const facts = await createMarketSnapshotSource(deps).facts();
    expect(facts.versions).toEqual([{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }]);
    expect(facts.plugins).toEqual([{ kind: 'runtime-plugin', pkg: '@p/hello', name: 'hello' }]);
    expect(facts.workbenchVersion?.installed).toBe('1.6.2');
    expect(facts.capabilities?.['a']?.status).toBe('ok');
  });

  it('verify 认 unit 与 plugin 的名字', async () => {
    const source = createMarketSnapshotSource(deps);
    await expect(source.verify(['unit:a', 'plugin:hello', 'plugin:@p/hello'])).resolves.toEqual([
      { target: 'unit:a', installed: true },
      { target: 'plugin:hello', installed: true },
      { target: 'plugin:@p/hello', installed: true },
    ]);
  });

  it('★ verify 认 spec：装过的包算装上了，没装的不算', async () => {
    const source = createMarketSnapshotSource(deps);
    const artifact = 'spec:git+ssh://git@host/org/repo.git#abc&path:/artifacts/pkg-a';
    const versioned = 'spec:pkg-a@1.0.0';
    const missing = 'spec:pkg-b@1.0.0';
    await expect(source.verify([artifact, versioned, missing])).resolves.toEqual([
      { target: artifact, installed: true },
      { target: versioned, installed: true },
      { target: missing, installed: false },
    ]);
  });

  it('★ 改过按包注册表的模块：索引那条不再覆盖它', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-snapshot-registry-'));
    setUserRegistry(dir, 'pkg-a', 'https://mine.example/');
    const source = {
      id: 's1',
      label: 's1',
      kind: 'git' as const,
      url: 'https://host/org/repo.git',
      ref: 'main',
    };
    const index = {
      format: 1 as const,
      plugins: ['pkg-a', 'pkg-b'].map((name) => ({
        name,
        versions: [
          {
            version: '1.2.0',
            source: {
              type: 'git' as const,
              url: 'https://host/org/repo.git',
              commit: 'a'.repeat(40),
              path: `packages/${name}`,
            },
          },
        ],
      })),
    };

    const facts = await createMarketSnapshotSource({
      ...deps,
      profileDir: dir,
      modules: () => [
        { pkg: 'pkg-a', unit: 'a', version: '1.0.0', fromRegistry: true },
        { pkg: 'pkg-b', unit: 'b', version: '1.0.0', fromRegistry: true },
      ],
      readSources: () => ({ sources: [source], selected: 's1', transports: {} }),
      cached: () => index,
      isNewer: (latest, installed) => latest !== installed,
    }).facts();

    expect(facts.installed.map((row) => row.pkg)).toEqual(['pkg-b']);
    rmSync(dir, { recursive: true, force: true });
  });

  it('★ 只检查当前模块来源，未选中模块来源更高版本也不认', async () => {
    const calls: string[] = [];
    const facts = await createMarketSnapshotSource({
      ...deps,
      readSources: () => ({ sources: [sourceOf('s1'), sourceOf('s2')], selected: 's2', transports: {} }),
      cached: (source) => {
        calls.push(source.id);
        return indexOf(source.id === 's1' ? '9.0.0' : '1.2.0');
      },
      isNewer: (latest, installed) => latest !== installed,
    }).facts();

    expect(facts.installed).toHaveLength(1);
    expect(facts.installed[0]).toMatchObject({ pkg: 'pkg-a', version: '1.2.0', sourceId: 's2' });
    expect(calls).toEqual(['s2']);
  });

  it('当前模块来源没有更新时，未选中模块来源有更新也不算', async () => {
    const calls: string[] = [];
    const source = (id: string): MarketSourceConfig => ({ ...sourceOf(id), url: `https://${id}.example/repo.git` });
    const facts = await createMarketSnapshotSource({
      ...deps,
      modules: () => [{ pkg: 'pkg-a', unit: 'a', version: '1.0.0' }],
      readSources: () => ({ sources: [source('s1'), source('s2')], selected: 's2', transports: {} }),
      cached: (one) => {
        calls.push(one.id);
        return one.id === 's1' ? indexOf('2.0.0') : indexOf('1.0.0');
      },
      isNewer: (latest, installed) => latest !== installed,
    }).facts();

    expect(facts.installed).toEqual([]);
    expect(calls).toEqual(['s2']);
  });

  it('没有当前模块来源时不检查，也不读任何模块来源缓存', async () => {
    const calls: string[] = [];
    const facts = await createMarketSnapshotSource({
      ...deps,
      modules: () => [{ pkg: 'pkg-a', unit: 'a', version: '1.0.0' }],
      readSources: () => ({ sources: [sourceOf('s1'), sourceOf('s2')], selected: null, transports: {} }),
      cached: (source) => {
        calls.push(source.id);
        return indexOf('2.0.0');
      },
      isNewer: (latest, installed) => latest !== installed,
    }).facts();

    expect(facts.installed).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('★ 切换当前模块来源后立即按新模块来源重算', async () => {
    let selected = 's1';
    const snapshot = createMarketSnapshotSource({
      ...deps,
      modules: () => [{ pkg: 'pkg-a', unit: 'a', version: '1.0.0' }],
      readSources: () => ({ sources: [sourceOf('s1'), sourceOf('s2')], selected, transports: {} }),
      cached: (source) => indexOf(source.id === 's1' ? '1.2.0' : '1.3.0'),
      isNewer: (latest, installed) => latest > installed,
    });

    expect((await snapshot.facts()).installed[0]).toMatchObject({ version: '1.2.0', sourceId: 's1' });
    selected = 's2';
    expect((await snapshot.facts()).installed[0]).toMatchObject({ version: '1.3.0', sourceId: 's2' });
  });

  it('★ 已安装检查跟着当前预发布通道设置走：空通道不提示 alpha，开 alpha 才提示', async () => {
    let channels: readonly string[] = [];
    const index: MarketIndex = {
      format: 1,
      plugins: [
        {
          name: 'pkg-a',
          versions: [
            { version: '1.9.0-alpha.0', source: { type: 'npm' } },
            { version: '1.8.0', source: { type: 'npm' } },
          ],
        },
      ],
    };
    const snapshot = createMarketSnapshotSource({
      ...deps,
      modules: () => [{ pkg: 'pkg-a', unit: 'a', version: '1.8.0' }],
      readSources: () => ({ sources: [sourceOf('s1')], selected: 's1', transports: {} }),
      cached: () => index,
      isNewer: (latest, installed) => (compareVersions(latest, installed) ?? 0) > 0,
      readPrereleaseChannels: () => channels,
    });

    expect((await snapshot.facts()).installed).toEqual([]);
    channels = ['alpha'];
    expect((await snapshot.facts()).installed[0]).toMatchObject({ pkg: 'pkg-a', version: '1.9.0-alpha.0' });
  });

  it('★★ shared 目标的 verify 与落地判定同口径：能力探测不可得时不算装上', async () => {
    const withoutProbe = createMarketSnapshotSource({ ...deps, probeUnit: undefined, plugins: () => [] });
    await expect(withoutProbe.verify(['shared:lib:foo', 'shared:lib:bar'])).resolves.toEqual([
      { target: 'shared:lib:foo', installed: false },
      { target: 'shared:lib:bar', installed: false },
    ]);

    const withProbe = createMarketSnapshotSource({
      ...deps,
      probeUnit: async () => ({ unit: 'a', status: 'ok' as const, needs: [] }),
      plugins: () => [],
    });
    await expect(withProbe.verify(['shared:lib:foo'])).resolves.toEqual([
      { target: 'shared:lib:foo', installed: true },
    ]);
  });

  it('★★ shared 目标的 verify：need 不 ok 或插件 broken 都不算装上', async () => {
    const badNeed = createMarketSnapshotSource({
      ...deps,
      probeUnit: async () => ({
        unit: 'a',
        status: 'ok' as const,
        needs: [{ id: 'n', kind: 'lib' as const, name: 'foo', status: 'outdated' as const, detail: '' }],
      }),
      plugins: () => [],
    });
    await expect(badNeed.verify(['shared:lib:foo'])).resolves.toEqual([
      { target: 'shared:lib:foo', installed: false },
    ]);

    const brokenPlugin = createMarketSnapshotSource({
      ...deps,
      probeUnit: async () => ({ unit: 'a', status: 'ok' as const, needs: [] }),
      plugins: () => [{ pkg: 'foo', name: 'foo', broken: true }],
    });
    await expect(brokenPlugin.verify(['shared:lib:foo'])).resolves.toEqual([
      { target: 'shared:lib:foo', installed: false },
    ]);
  });
});
