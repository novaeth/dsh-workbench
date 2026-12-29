import { describe, expect, it } from 'vitest';
import { marketSnapshotPluginOf } from '../market-snapshot-plugin';

describe('市场快照插件行', () => {
  it('必填 kind / pkg，其余只带出现过的字段', () => {
    expect(marketSnapshotPluginOf({ pkg: '@p/hello', name: 'hello' })).toStrictEqual({
      kind: 'runtime-plugin',
      pkg: '@p/hello',
      name: 'hello',
    });
  });

  it('local / broken 只认 true，可选字段全部保留', () => {
    expect(
      marketSnapshotPluginOf({
        pkg: '@p/hello',
        name: 'hello',
        installed: '1.0.0',
        latest: '1.1.0',
        local: false,
        broken: true,
        runtimeProblem: { label: '插件', need: 'a', have: 'b' },
      }),
    ).toStrictEqual({
      kind: 'runtime-plugin',
      pkg: '@p/hello',
      name: 'hello',
      installed: '1.0.0',
      latest: '1.1.0',
      broken: true,
      runtimeProblem: { label: '插件', need: 'a', have: 'b' },
    });
  });
});
