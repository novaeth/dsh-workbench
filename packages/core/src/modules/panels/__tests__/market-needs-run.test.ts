import { describe, expect, it } from 'vitest';
import type { Need, NeedState, PluginPlanStep } from '@dsh-workbench/shared';
import type { ResolvedPluginSource } from '@dsh-workbench/shared/host-internal/plugin';
import type { UnitCapability } from '@dsh-workbench/shared/host-internal/unit';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import { createNeedsRun } from '../model/market-transaction/market-needs-run';
import { approvalDirsOf, pendingBuildsOfError } from '../model/market-transaction/market-pending-builds';
import { supplyFailureOf } from '../model/market-transaction/market-install-error';
import type { MarketEntry } from '../model/market-transaction/market-types';
import { marketRuntimeOf } from './market-runtime-fixture';

const coding: Need = { kind: 'extension', runtime: 'opencli', name: 'coding', purpose: '测试' };

const entry: MarketEntry = {
  unit: 'gitops',
  titleKey: 'gitops',
  needs: [coding],
  capability: { unit: 'gitops', status: 'ok', needs: [] },
};

const stateOf = (kind: NeedState['kind'], name: string, status: NeedState['status'], extra: Partial<NeedState> = {}): NeedState => ({
  id: `${kind}:${name}`,
  kind,
  name,
  status,
  detail: '假探测',
  ...extra,
});

const capability = (status: UnitCapability['status'], needs: readonly NeedState[]): UnitCapability => ({
  unit: 'gitops',
  status,
  needs: [...needs],
  detail: '假探测',
});

function depsOf(input: {
  readonly capabilityOf: (unit: string) => Promise<UnitCapability>;
  readonly looseEntry?: () => Promise<MarketEntry>;
  readonly runAll?: (steps: readonly PluginPlanStep[]) => Promise<void>;
}) {
  const lines: string[] = [];
  const libs: string[] = [];
  const installed: string[] = [];
  const deps = {
    core: {
      requireKnown: () => undefined,
      capabilityOf: input.capabilityOf,
      looseEntry: input.looseEntry ?? (async () => entry),
      probeSharing: async () => undefined,
      pluginUpdatePlan: (plugin: string): ResolvedPluginSource => {
        const line = `'opencli' plugin update '${plugin}'`;
        return { ok: true, steps: [{ kind: 'run', line }], line };
      },
    },
    runtime: marketRuntimeOf({
      buildApproval: approvalDirsOf(undefined, []),
      run: async (line: string) => {
        lines.push(line);
      },
      runAll: input.runAll ?? (async () => undefined),
      beforeLib: () => libs.push('before'),
      afterLib: () => libs.push('after'),
      onInstalled: (unit: string) => installed.push(unit),
    }),
  };
  return { deps, lines, libs, installed };
}

function needsRunOf(
  deps: ReturnType<typeof depsOf>['deps'],
  overrides: { readonly run?: (line: string) => Promise<void> } = {},
) {
  const runtime =
    overrides.run === undefined
      ? deps.runtime
      : {
          ...deps.runtime,
          installPorts: { ...deps.runtime.installPorts, run: overrides.run },
        };
  return createNeedsRun(deps.core, runtime);
}

describe('按一份声明装 / 更新依赖', () => {
  it('★ 装缺的那条：声明从调用方来（不是再按 unit 读一遍）', async () => {
    const missing = capability('missing', [
      stateOf('extension', 'coding', 'missing', { command: "'opencli' plugin install 'git@x:coding.git'" }),
    ]);
    const { deps, lines, installed } = depsOf({ capabilityOf: async () => missing });
    const run = needsRunOf(deps);

    expect(await run.install('gitops', [coding])).toEqual(entry);
    expect(lines).toEqual(["'opencli' plugin install 'git@x:coding.git'"]);
    expect(installed).toEqual(['gitops']);
  });

  it('没有缺的 → 一条命令都不跑，只记一次装好', async () => {
    const { deps, lines, installed } = depsOf({ capabilityOf: async () => capability('ok', []) });
    const run = needsRunOf(deps);

    expect(await run.install('gitops', [coding])).toEqual(entry);
    expect(lines).toEqual([]);
    expect(installed).toEqual(['gitops']);
  });

  it('★ 更新过期的：lib 一组带 before/after，extension 一组照旧', async () => {
    const lib = { kind: 'lib' as const, name: 'opencli-workflow', version: '1.1.24', purpose: '跑工作流' };
    const outdated = capability('outdated', [
      stateOf('lib', 'opencli-workflow', 'outdated', { installed: '1.1.24', latest: '1.1.30' }),
      stateOf('extension', 'demo', 'outdated'),
    ]);
    const { deps, lines, libs } = depsOf({ capabilityOf: async () => outdated });
    const run = needsRunOf(deps);

    expect(await run.update('gitops', [lib, coding])).toEqual(entry);
    expect(libs).toEqual(['before', 'after']);
    expect(lines).toEqual([
      "'opencli' plugin update 'opencli-workflow'",
      "'opencli' plugin update 'demo'",
    ]);
  });

  it('状态是旧了、却一条能跑的命令都没有 → 直说这一格没更新命令', async () => {
    const { deps } = depsOf({ capabilityOf: async () => capability('outdated', []) });
    const run = needsRunOf(deps);

    await expect(run.update('gitops', [coding])).rejects.toThrow(/没有可执行的更新命令/);
  });

  it('★ 更新计划有多步时按步骤跑，不拼成一行', async () => {
    const steps: readonly PluginPlanStep[] = [
      { kind: 'remove', path: '/tmp/clis/demo' },
      { kind: 'link', target: '/tmp/pkg/demo', path: '/tmp/clis/demo' },
    ];
    const outdated = capability('outdated', [
      stateOf('extension', 'demo', 'outdated', { command: '旧命令', steps }),
    ]);
    const ran: (readonly PluginPlanStep[])[] = [];
    const { deps, lines } = depsOf({
      capabilityOf: async () => outdated,
      runAll: async (value) => {
        ran.push(value);
      },
    });
    const run = needsRunOf(deps);

    await run.update('gitops', [coding]);

    expect(ran).toEqual([steps]);
    expect(lines).toEqual([]);
  });
});

describe('补装依赖失败时的结构化结论', () => {
  const lib: Need = { kind: 'lib', name: 'opencli-workflow', version: '1.0.0', purpose: '跑工作流' };

  async function caughtOf(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    return undefined;
  }

  it('★ 必需依赖失败：带失败依赖、未尝试的必需依赖与类别，后面的不再尝试', async () => {
    const missing = capability('missing', [
      stateOf('lib', 'opencli-workflow', 'missing', { command: 'cmd-lib' }),
      stateOf('extension', 'coding', 'missing', { command: 'cmd-coding' }),
    ]);
    const { deps, lines } = depsOf({ capabilityOf: async () => missing });
    const run = needsRunOf(deps, {
      run: async (line) => {
        lines.push(line);
        throw new Error('（退出码 1）：boom');
      },
    });

    const caught = await caughtOf(run.install('gitops', [lib, coding]));

    expect(lines).toEqual(['cmd-lib']);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('（退出码 1）：boom');
    expect(supplyFailureOf(caught)).toEqual({
      need: { kind: 'lib', name: 'opencli-workflow' },
      remaining: [{ kind: 'extension', name: 'coding' }],
      cause: 'command-failed',
    });
  });

  it('★ 可选依赖失败不致命：后续必需依赖照常补装，整体仍是成功', async () => {
    const missing = capability('missing', [
      stateOf('extension', 'optional-demo', 'missing', { command: 'cmd-optional', required: false }),
      stateOf('extension', 'coding', 'missing', { command: 'cmd-coding' }),
    ]);
    const ran: string[] = [];
    const { deps, installed } = depsOf({ capabilityOf: async () => missing });
    const run = needsRunOf(deps, {
      run: async (line) => {
        ran.push(line);
        if (line === 'cmd-optional') throw new Error('可选依赖装不上');
      },
    });

    await expect(run.install('gitops', [coding])).resolves.toEqual(entry);
    expect(ran).toEqual(['cmd-optional', 'cmd-coding']);
    expect(installed).toEqual(['gitops']);
  });

  it('★ 重试只补还缺的：第一次失败后再次补装，已经好的一项不再跑', async () => {
    const missingBoth = capability('missing', [
      stateOf('lib', 'opencli-workflow', 'missing', { command: 'cmd-lib' }),
      stateOf('extension', 'coding', 'missing', { command: 'cmd-coding' }),
    ]);
    const onlyCoding = capability('missing', [stateOf('extension', 'coding', 'missing', { command: 'cmd-coding' })]);
    let probes = 0;
    const attempts: string[] = [];
    const { deps, installed } = depsOf({
      capabilityOf: async () => {
        probes += 1;
        return probes === 1 ? missingBoth : onlyCoding;
      },
    });
    const run = needsRunOf(deps, {
      run: async (line) => {
        attempts.push(line);
        if (line === 'cmd-lib') throw new Error('第一次失败');
      },
    });

    await expect(run.install('gitops', [lib, coding])).rejects.toThrow('第一次失败');
    await expect(run.install('gitops', [lib, coding])).resolves.toEqual(entry);
    expect(attempts).toEqual(['cmd-lib', 'cmd-coding']);
    expect(installed).toEqual(['gitops']);
  });

  it('★ 失败类别取探测结论与待批构建脚本：env-missing / no-install-method / build-blocked', async () => {
    const envMissing = capability('missing', [
      stateOf('lib', 'opencli-workflow', 'missing', { command: 'cmd-lib', provision: 'env-missing' }),
    ]);
    const envDeps = depsOf({ capabilityOf: async () => envMissing });
    const envRun = needsRunOf(envDeps.deps);
    const envCaught = await caughtOf(envRun.install('gitops', [lib]));
    expect(supplyFailureOf(envCaught)).toMatchObject({ cause: 'env-missing' });
    expect(envDeps.lines).toEqual([]);

    const tool: Need = {
      kind: 'bin',
      name: 'tool',
      purpose: '测试',
      install: { kind: 'release', repo: 'acme/tool', version: '1.0.0', assets: { macos: 'x' }, bin: 'tool' },
    };
    const binMissing = capability('missing', [stateOf('bin', 'tool', 'missing')]);
    const binDeps = depsOf({ capabilityOf: async () => binMissing });
    const binRun = needsRunOf(binDeps.deps);
    const binCaught = await caughtOf(binRun.install('gitops', [tool]));
    expect(supplyFailureOf(binCaught)).toMatchObject({ cause: 'no-install-method' });

    const blockedMissing = capability('missing', [
      stateOf('lib', 'opencli-workflow', 'missing', { command: 'cmd-lib' }),
    ]);
    const blockedDeps = depsOf({ capabilityOf: async () => blockedMissing });
    const blockedRun = needsRunOf(blockedDeps.deps, {
      run: async () => {
        throw new WorkbenchDataError('build-blocked', 'Ignored build scripts', { pendingBuilds: ['sharp'] });
      },
    });
    const blockedCaught = await caughtOf(blockedRun.install('gitops', [lib]));
    expect(supplyFailureOf(blockedCaught)).toMatchObject({ cause: 'build-blocked' });
    expect(pendingBuildsOfError(blockedCaught)).toEqual(['sharp']);
  });
});
