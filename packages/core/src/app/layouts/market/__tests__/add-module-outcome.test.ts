import { describe, expect, it } from 'vitest';
import type {
  BundleApplication,
  BundleSupplyState,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { addModuleFlowViewOf } from '../add/add-module-flow';
import {
  addModuleOutcomeOf,
  addModuleResultKindOf,
  addModuleToastOf,
  type AddModuleOutcomeState,
  type AddModuleResultKind,
  type AddModuleToast,
} from '../add/add-module-outcome';
import { addTaskStatusOf, type AddTaskStatus } from '../add/use-add-task';
import type {
  MarketAddTaskOutcome,
  MarketAddTaskPhase,
} from '../market-detail/market-add-task-types';
import type { MarketAddTask } from '../market-state/market-add-task';

function outcomeOf(application: BundleApplication, supplyState: BundleSupplyState): MarketAddTaskOutcome {
  return {
    change: { application, stage: 'install', changed: false, target: '@acme/widgets' },
    module: { kind: 'module', pkg: '@acme/widgets', unit: 'widgets', version: '1.2.0' },
    supply: { state: supplyState },
  };
}

function taskOf(phase: MarketAddTaskPhase, outcome: MarketAddTaskOutcome | null): MarketAddTask {
  return { phase, outcome } as unknown as MarketAddTask;
}

interface FlowFlags {
  readonly result: boolean;
  readonly installing: boolean;
  readonly failed: boolean;
  readonly partial: boolean;
  readonly overridden: boolean;
  readonly actions: readonly string[];
}

interface OutcomeRow {
  readonly label: string;
  readonly phase: MarketAddTaskPhase;
  readonly outcome: MarketAddTaskOutcome | null;
  readonly state: AddModuleOutcomeState;
  readonly status: AddTaskStatus;
  readonly awayToast: AddModuleToast | undefined;
  readonly viewingToast: AddModuleToast | undefined;
  readonly flow: FlowFlags;
  readonly resultKind: AddModuleResultKind | null;
}

const rows: readonly OutcomeRow[] = [
  {
    label: 'installing：尚在安装，没有结果动作与提示',
    phase: 'installing',
    outcome: null,
    state: 'installing',
    status: 'installing',
    awayToast: undefined,
    viewingToast: undefined,
    flow: { result: false, installing: true, failed: false, partial: false, overridden: false, actions: [] },
    resultKind: null,
  },
  {
    label: 'late：离开期间装好了（settled + outcome null）按完成算，不给失败动作',
    phase: 'settled',
    outcome: null,
    state: 'late',
    status: 'settled',
    awayToast: 'done',
    viewingToast: 'viewDone',
    flow: { result: true, installing: false, failed: false, partial: false, overridden: false, actions: ['close'] },
    resultKind: null,
  },
  {
    label: 'settled：装完生效',
    phase: 'settled',
    outcome: outcomeOf('applied', 'installed'),
    state: 'settled',
    status: 'settled',
    awayToast: 'done',
    viewingToast: 'viewDone',
    flow: { result: true, installing: false, failed: false, partial: false, overridden: false, actions: ['close'] },
    resultKind: 'took-effect',
  },
  {
    label: 'partial：装上了但依赖没装上',
    phase: 'settled',
    outcome: outcomeOf('applied', 'failed'),
    state: 'partial',
    status: 'partial',
    awayToast: 'partial',
    viewingToast: 'viewPartial',
    flow: { result: true, installing: false, failed: false, partial: true, overridden: false, actions: ['close', 'retryDeps'] },
    resultKind: 'supply-failed',
  },
  {
    label: 'failed：安装失败',
    phase: 'settled',
    outcome: outcomeOf('failed', 'installed'),
    state: 'failed',
    status: 'failed',
    awayToast: 'failed',
    viewingToast: undefined,
    flow: {
      result: true,
      installing: false,
      failed: true,
      partial: false,
      overridden: false,
      actions: ['close', 'changeRegistry', 'retry'],
    },
    resultKind: 'failed',
  },
  {
    label: 'cancelled：取消落定，不弹完成提示',
    phase: 'settled',
    outcome: outcomeOf('cancelled', 'installed'),
    state: 'cancelled',
    status: 'cancelled',
    awayToast: undefined,
    viewingToast: undefined,
    flow: { result: true, installing: false, failed: false, partial: false, overridden: false, actions: ['close'] },
    resultKind: 'cancelled',
  },
  {
    label: 'overridden：被覆盖单独一类',
    phase: 'settled',
    outcome: outcomeOf('overridden', 'installed'),
    state: 'overridden',
    status: 'overridden',
    awayToast: 'done',
    viewingToast: 'viewDone',
    flow: { result: true, installing: false, failed: false, partial: false, overridden: true, actions: ['close'] },
    resultKind: 'overridden',
  },
];

describe('加模块结果态：7 种态一张对齐表（状态 / 提示 / 视图 flags / 结果文案 kind）', () => {
  for (const row of rows) {
    it(`★ ${row.label}`, () => {
      const task = taskOf(row.phase, row.outcome);
      expect(addModuleOutcomeOf(task)).toBe(row.state);
      expect(addTaskStatusOf(task)).toBe(row.status);
      expect(addModuleToastOf(row.state, false)).toBe(row.awayToast);
      expect(addModuleToastOf(row.state, true)).toBe(row.viewingToast);

      const view = addModuleFlowViewOf({ taskPhase: row.phase, outcome: row.outcome });
      expect({
        result: view.result,
        installing: view.installing,
        failed: view.failed,
        partial: view.partial,
        overridden: view.overridden,
        actions: view.actions,
      }).toEqual(row.flow);

      const kind =
        row.outcome === null
          ? null
          : addModuleResultKindOf({
              change: row.outcome.change,
              supplyState: row.outcome.supply.state,
              plugin: row.outcome.plugin !== undefined,
            });
      expect(kind).toBe(row.resultKind);
    });
  }

  it('★ 任务阶段 failed / installing 先于 outcome 决定结果态', () => {
    const outcome = outcomeOf('applied', 'installed');
    expect(addModuleOutcomeOf(taskOf('failed', outcome))).toBe('failed');
    expect(addModuleOutcomeOf(taskOf('installing', outcome))).toBe('installing');
  });

  it('★ 结果文案 kind 的细分：插件优先，written 归 settled 但说重启，not-a-module 归 settled 但安静', () => {
    const restart = outcomeOf('restart-required', 'installed');
    expect(addModuleOutcomeOf(taskOf('settled', restart))).toBe('settled');
    expect(
      addModuleResultKindOf({ change: restart.change, supplyState: restart.supply.state, plugin: false }),
    ).toBe('restart');

    const notModule = outcomeOf('applied', 'not-a-module');
    expect(addModuleOutcomeOf(taskOf('settled', notModule))).toBe('settled');
    expect(
      addModuleResultKindOf({ change: notModule.change, supplyState: notModule.supply.state, plugin: false }),
    ).toBe('quiet');

    const partial = outcomeOf('applied', 'failed');
    expect(addModuleResultKindOf({ change: partial.change, supplyState: partial.supply.state, plugin: true })).toBe(
      'plugin',
    );
  });
});
