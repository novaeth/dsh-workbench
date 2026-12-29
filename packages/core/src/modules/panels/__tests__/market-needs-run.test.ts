import { describe, expect, it } from 'vitest';
import type { Need, NeedState, PluginPlanStep } from '@dsh-workbench/shared';
import type { ResolvedPluginSource, UnitCapability } from '@dsh-workbench/shared/host-internal';
import { createNeedsRun } from '../model/market-transaction/market-needs-run';
import type { MarketEntry } from '../model/market-transaction/market-types';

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
    requireKnown: () => undefined,
    capabilityOf: input.capabilityOf,
    looseEntry: input.looseEntry ?? (async () => entry),
    probeSharing: async () => undefined,
    buildPolicyDirs: () => [] as string[],
    pluginUpdatePlan: (plugin: string): ResolvedPluginSource => {
      const line = `'opencli' plugin update '${plugin}'`;
      return { ok: true, steps: [{ kind: 'run', line }], line };
    },
    run: async (line: string) => {
      lines.push(line);
    },
    runAll: input.runAll ?? (async () => undefined),
    beforeLib: () => libs.push('before'),
    afterLib: () => libs.push('after'),
    onInstalled: (unit: string) => installed.push(unit),
  };
  return { deps, lines, libs, installed };
}

describe('按一份声明装 / 更新依赖', () => {
  it('★ 装缺的那条：声明从调用方来（不是再按 unit 读一遍）', async () => {
    const missing = capability('missing', [
      stateOf('extension', 'coding', 'missing', { command: "'opencli' plugin install 'git@x:coding.git'" }),
    ]);
    const { deps, lines, installed } = depsOf({ capabilityOf: async () => missing });
    const run = createNeedsRun(deps);

    expect(await run.install('gitops', [coding])).toEqual(entry);
    expect(lines).toEqual(["'opencli' plugin install 'git@x:coding.git'"]);
    expect(installed).toEqual(['gitops']);
  });

  it('没有缺的 → 一条命令都不跑，只记一次装好', async () => {
    const { deps, lines, installed } = depsOf({ capabilityOf: async () => capability('ok', []) });
    const run = createNeedsRun(deps);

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
    const run = createNeedsRun(deps);

    expect(await run.update('gitops', [lib, coding])).toEqual(entry);
    expect(libs).toEqual(['before', 'after']);
    expect(lines).toEqual([
      "'opencli' plugin update 'opencli-workflow'",
      "'opencli' plugin update 'demo'",
    ]);
  });

  it('状态是旧了、却一条能跑的命令都没有 → 直说这一格没更新命令', async () => {
    const { deps } = depsOf({ capabilityOf: async () => capability('outdated', []) });
    const run = createNeedsRun(deps);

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
    const run = createNeedsRun(deps);

    await run.update('gitops', [coding]);

    expect(ran).toEqual([steps]);
    expect(lines).toEqual([]);
  });
});
