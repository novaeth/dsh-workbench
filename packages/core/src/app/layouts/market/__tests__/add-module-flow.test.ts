import { describe, expect, it } from 'vitest';
import type { BundleSupplyState } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { addModuleBuildsOf, addModuleFlowViewOf, pendingBuildsOfOutcome } from '../add/add-module-flow';

function outcomeOf(
  application: 'applied' | 'failed' | 'overridden',
  supplyState: BundleSupplyState,
): {
  change: {
    readonly application: 'applied' | 'failed' | 'overridden';
    readonly pendingBuilds?: readonly string[] | undefined;
  };
  supply: { readonly state: BundleSupplyState; readonly pendingBuilds?: readonly string[] | undefined };
  readonly module: { readonly pkg: string };
} {
  return {
    change: { application },
    supply: { state: supplyState },
    module: { pkg: '@acme/widgets' },
  };
}

describe('add-module-flow：统一的 builds 口径与结果动作矩阵', () => {
  it('★ builds 取 change ∪ supply ∪ failure.pendingBuilds 去重', () => {
    expect(
      addModuleBuildsOf({
        outcome: {
          change: { pendingBuilds: ['esbuild', 'sharp'] },
          supply: { pendingBuilds: ['sharp'] },
        },
        failureBuilds: ['rollup'],
      }),
    ).toEqual(['esbuild', 'sharp', 'rollup']);
    expect(addModuleBuildsOf({ outcome: null })).toEqual([]);
  });

  it('★ 失败且无待装构建：换来源 + 重试；失败但仍有待装构建：只给批准安装', () => {
    const failed = addModuleFlowViewOf({ phase: 'result', outcome: outcomeOf('failed', 'installed') });
    expect(failed.failed).toBe(true);
    expect(failed.actions).toEqual(['close', 'changeRegistry', 'retry']);

    const pending = addModuleFlowViewOf({
      phase: 'result',
      outcome: outcomeOf('failed', 'installed'),
      failureBuilds: ['esbuild'],
    });
    expect(pending.builds).toEqual(['esbuild']);
    expect(pending.actions).toEqual(['close', 'approve']);
  });

  it('★ 非模块态：先移除，再关闭；成功装完只留关闭', () => {
    const notModule = addModuleFlowViewOf({ phase: 'result', outcome: outcomeOf('failed', 'not-a-module') });
    expect(notModule.notModule).toBe(true);
    expect(notModule.removePkg).toBe('@acme/widgets');
    expect(notModule.actions).toEqual(['remove', 'close', 'changeRegistry', 'retry']);

    const done = addModuleFlowViewOf({ phase: 'result', outcome: outcomeOf('applied', 'installed') });
    expect(done.failed).toBe(false);
    expect(done.overridden).toBe(false);
    expect(done.actions).toEqual(['close']);

    const overridden = addModuleFlowViewOf({ phase: 'result', outcome: outcomeOf('overridden', 'installed') });
    expect(overridden.result).toBe(true);
    expect(overridden.failed).toBe(false);
    expect(overridden.overridden).toBe(true);
    expect(overridden.actions).toEqual(['close']);
  });

  it('★ 任务弹层口径与向导一致：task failed 按失败算，settled 按结果算，installing 无结果动作', () => {
    const taskFailed = addModuleFlowViewOf({
      taskPhase: 'failed',
      outcome: outcomeOf('applied', 'installed'),
    });
    expect(taskFailed.result).toBe(true);
    expect(taskFailed.failed).toBe(true);
    expect(taskFailed.actions).toEqual(['close', 'changeRegistry', 'retry']);

    const installing = addModuleFlowViewOf({ taskPhase: 'installing', outcome: null });
    expect(installing.installing).toBe(true);
    expect(installing.result).toBe(false);
    expect(installing.actions).toEqual([]);
  });
});

describe('批准清单：装包与装依赖两处的一份合集', () => {
  it('两处都有 → 合起来去重；只有一处 → 就那一处', () => {
    expect(
      pendingBuildsOfOutcome({
        change: { pendingBuilds: ['sharp'] },
        supply: { pendingBuilds: ['sharp', '@jackwener/opencli'] },
      }),
    ).toEqual(['sharp', '@jackwener/opencli']);
    expect(pendingBuildsOfOutcome({ change: {}, supply: { pendingBuilds: ['esbuild'] } })).toEqual(['esbuild']);
    expect(pendingBuildsOfOutcome({ change: { pendingBuilds: ['esbuild'] }, supply: {} })).toEqual(['esbuild']);
    expect(pendingBuildsOfOutcome({ change: {} })).toEqual([]);
  });
});
