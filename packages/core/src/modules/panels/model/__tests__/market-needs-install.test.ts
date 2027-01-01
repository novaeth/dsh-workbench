import { describe, expect, it } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import type { Need, NeedState } from '@dsh-workbench/shared/host-internal/unit';
import { installMissingNeed } from '../market-transaction/market-needs-run';
import { marketRuntimeOf } from '../../__tests__/market-runtime-fixture';

interface LegacyMissingDeps {
  readonly declared?: readonly Need[];
  readonly installRelease?: ((need: Need) => Promise<string>) | undefined;
  readonly buildApproval?: { readonly dirs: readonly string[] };
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly run?: (line: string) => Promise<void>;
  readonly runAll?: () => Promise<void>;
  readonly beforeLib?: () => void;
  readonly afterLib?: () => void;
  readonly logger?: { info?: (line: string) => void } | undefined;
}

const stateOf = (patch: Partial<NeedState>): NeedState => ({
  id: 'bin:gh',
  kind: 'bin',
  name: 'gh',
  status: 'missing',
  detail: '运行时里没有 gh 命令（不是我们装的）',
  ...patch,
});

function depsOf(patch: LegacyMissingDeps = {}) {
  const ran: string[] = [];
  const merged = {
    declared: [],
    installRelease: undefined,
    approvedBuilds: undefined,
    buildApproval: { dirs: [] },
    run: async (line: string) => {
      ran.push(line);
    },
    runAll: async () => {},
    beforeLib: () => {},
    afterLib: () => {},
    ...patch,
  };
  return {
    ran,
    input: {
      declared: merged.declared,
      approvedBuilds: merged.approvedBuilds,
      run: merged.run,
      runAll: merged.runAll,
    },
    runtime: marketRuntimeOf({
      installRelease: merged.installRelease,
      buildApproval: merged.buildApproval,
      beforeLib: merged.beforeLib,
      afterLib: merged.afterLib,
    }),
  };
}

function runNeed(
  state: NeedState,
  deps: ReturnType<typeof depsOf>,
): Promise<void> {
  return installMissingNeed(state, deps.input, deps.runtime);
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

    await runNeed(stateOf({}), deps);

    expect(installed).toEqual(['gh']);
    expect(deps.ran).toEqual([]);
  });

  it('★ 声明了 release 却没人接上安装 → 说清楚，而不是偷偷跑空', async () => {
    const deps = depsOf({ declared: [GH], installRelease: undefined });

    await expect(runNeed(stateOf({}), deps)).rejects.toThrow('没有接上二进制安装');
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

    await runNeed(
      stateOf({ id: 'lib:opencli-workflow', kind: 'lib', name: 'opencli-workflow', command: 'pnpm add opencli-workflow@1.1.31' }),
      deps,
    );

    expect(order).toEqual(['before', 'pnpm add opencli-workflow@1.1.31', 'after']);
  });

  it('★ 拿不到来源 / 没有命令 → 各自一句人话，不吞', async () => {
    const missingCommand = depsOf();
    await expect(runNeed(stateOf({}), missingCommand)).rejects.toThrow('没有可执行的安装命令');

    const problem = depsOf();
    await expect(runNeed(stateOf({ provision: 'env-missing' }), problem)).rejects.toThrow();
  });
});
