import { describe, expect, it } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import type { Need, NeedState } from '@dsh-workbench/shared/host-internal/base';
import { installMissingNeed, type MissingNeedsDeps } from '../market-transaction/market-needs-install';

const stateOf = (patch: Partial<NeedState>): NeedState => ({
  id: 'bin:gh',
  kind: 'bin',
  name: 'gh',
  status: 'missing',
  detail: '运行时里没有 gh 命令（不是我们装的）',
  ...patch,
});

function depsOf(patch: Partial<MissingNeedsDeps> = {}): MissingNeedsDeps & { ran: string[] } {
  const ran: string[] = [];
  return {
    ran,
    declared: [],
    installRelease: undefined,
    approvedBuilds: undefined,
    buildApproval: { dirs: [] },
    run: async (line) => {
      ran.push(line);
    },
    runAll: async () => {},
    beforeLib: () => {},
    afterLib: () => {},
    ...patch,
  };
}

const GH: Need = binNeedOf('gh', {
  install: {
    kind: 'release',
    repo: 'cli/cli',
    version: '2.106.0',
    assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
    bin: 'bin/gh',
  },
});

describe('installMissingNeed：缺的那条依赖怎么补上', () => {
  it('★ release 形式的 bin → 走发布产物安装，不拼 shell 命令', async () => {
    const installed: string[] = [];
    const deps = depsOf({
      declared: [GH],
      installRelease: async (need) => {
        installed.push(need.name);
        return '/w/bin/gh';
      },
    });

    await installMissingNeed(stateOf({}), deps);

    expect(installed).toEqual(['gh']);
    expect(deps.ran).toEqual([]);
  });

  it('★ 声明了 release 却没人接上安装 → 说清楚，而不是偷偷跑空', async () => {
    const deps = depsOf({ declared: [GH], installRelease: undefined });

    await expect(installMissingNeed(stateOf({}), deps)).rejects.toThrow('没有接上二进制安装');
  });

  it('★ 有命令的依赖照旧跑那条命令；lib 前后各调一次钩子', async () => {
    const order: string[] = [];
    const deps = depsOf({
      declared: [{ kind: 'lib', name: 'opencli-workflow', purpose: '共用依赖', sources: [{ kind: 'npm', package: 'opencli-workflow' }] }],
      beforeLib: () => order.push('before'),
      afterLib: () => order.push('after'),
      run: async (line) => {
        order.push(line);
      },
    });

    await installMissingNeed(
      stateOf({ id: 'lib:opencli-workflow', kind: 'lib', name: 'opencli-workflow', command: 'pnpm add opencli-workflow@1.1.31' }),
      deps,
    );

    expect(order).toEqual(['before', 'pnpm add opencli-workflow@1.1.31', 'after']);
  });

  it('★ 拿不到来源 / 没有命令 → 各自一句人话，不吞', async () => {
    const missingCommand = depsOf();
    await expect(installMissingNeed(stateOf({}), missingCommand)).rejects.toThrow('没有可执行的安装命令');

    const problem = depsOf();
    await expect(installMissingNeed(stateOf({ provision: 'env-missing' }), problem)).rejects.toThrow();
  });
});
