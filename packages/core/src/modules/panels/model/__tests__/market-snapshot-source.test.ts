import { describe, expect, it } from 'vitest';
import { createMarketSnapshotSource } from '../market-snapshot-source';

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
  plugins: () => [{ package: '@p/hello', name: 'hello' }],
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

  it('verify 认 unit 与 plugin 的名字', () => {
    const source = createMarketSnapshotSource(deps);
    expect(source.verify(['unit:a', 'plugin:hello', 'plugin:@p/hello'])).toEqual([
      { target: 'unit:a', installed: true, usable: true },
      { target: 'plugin:hello', installed: true, usable: true },
      { target: 'plugin:@p/hello', installed: true, usable: true },
    ]);
  });
});
