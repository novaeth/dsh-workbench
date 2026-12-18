import { describe, expect, it } from 'vitest';
import { createMarketSnapshotSource } from '../market-update/market-snapshot-source';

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
      { target: 'unit:a', installed: true, usable: true },
      { target: 'plugin:hello', installed: true, usable: true },
      { target: 'plugin:@p/hello', installed: true, usable: true },
    ]);
  });

  it('★ verify 认 spec：装过的包算装上了，没装的不算', async () => {
    const source = createMarketSnapshotSource(deps);
    const artifact = 'spec:git+ssh://git@host/org/repo.git#abc&path:/artifacts/pkg-a';
    const versioned = 'spec:pkg-a@1.0.0';
    const missing = 'spec:pkg-b@1.0.0';
    await expect(source.verify([artifact, versioned, missing])).resolves.toEqual([
      { target: artifact, installed: true, usable: true },
      { target: versioned, installed: true, usable: true },
      { target: missing, installed: false, usable: true },
    ]);
  });
});
