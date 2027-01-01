import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ActivityEntry,
  MarketActionPayload,
  MarketJournalSnapshot,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { Translate } from '@dsh-workbench/shared';
import {
  actionToastOf,
  adoptableAddOf,
  adoptableActionsOf,
  createMarketActionRuntime,
} from '../market-state/market-action-runtime';
import {
  addTaskTextsOf,
  createMarketAddTask,
  type MarketAddTaskOutcome,
} from '../market-state/market-add-task';
import {
  createMarketTransientRuntime,
  installMarketTransientRuntime,
  marketTransientFacts,
} from '../market-state/market-transient-state';
import { addTaskStatusOf } from '../add/use-add-task';

const OUTCOME: MarketAddTaskOutcome = {
  change: { application: 'applied', stage: 'install', changed: true, target: '@acme/widgets' },
  module: { kind: 'module', pkg: '@acme/widgets', unit: 'widgets', version: '1.2.0' },
  supply: { state: 'installed' },
};

const BEGIN = {
  requestId: 'req-add-1',
  spec: '@acme/widgets',
  doneText: '装好了',
  failedText: '没装上',
  viewDoneText: '模块已安装',
};

function runtimeOf(query: (requestId: string) => Promise<MarketActionPayload>) {
  const toasts: string[] = [];
  const toastKinds: Array<string | undefined> = [];
  const refresh = vi.fn();
  let runtime: ReturnType<typeof createMarketActionRuntime> | null = null;
  const add = createMarketAddTask({
    reconcile: () => {
      void runtime?.reconcile();
    },
    toast: (text, kind) => {
      toasts.push(text);
      toastKinds.push(kind);
    },
    refresh,
    now: () => 1_000,
  });
  runtime = createMarketActionRuntime({
    query,
    toast: (text) => toasts.push(text),
    refresh,
    after: () => 0,
    cancel: () => undefined,
    now: () => 1_000,
    add,
  });
  return { runtime, add, toasts, toastKinds, refresh };
}

function never(requestId: string): Promise<MarketActionPayload> {
  return Promise.reject(new Error('unused ' + requestId));
}

function settledPayload(): MarketActionPayload {
  return {
    state: 'settled',
    entry: {
      requestId: BEGIN.requestId,
      target: 'spec:@acme/widgets',
      kind: 'installing',
      status: 'succeeded',
      landing: 'roster',
      startedAt: 900,
      version: '1.2.0',
      outcome: {
        kind: 'module',
        unit: 'widgets',
        pkg: '@acme/widgets',
        state: 'installed',
        application: 'applied',
      },
    },
  };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

beforeEach(() => {
  installMarketTransientRuntime(createMarketTransientRuntime());
});

describe('添加模块：安装任务进市场动作运行时', () => {
  it('★ 开始安装 → 任务在运行时里，同时写进在途事实（行与页头那把锁）', () => {
    const { add } = runtimeOf(never);
    let notified = 0;
    add.subscribe(() => {
      notified += 1;
    });

    expect(add.begin(BEGIN)).toBe(true);

    expect(add.current()).toMatchObject({
      requestId: BEGIN.requestId,
      spec: BEGIN.spec,
      phase: 'installing',
    });
    expect(marketTransientFacts().pending).toMatchObject({
      action: 'install',
      requestId: BEGIN.requestId,
      label: BEGIN.spec,
    });
    expect(notified).toBeGreaterThan(0);
  });

  it('★ 一次只有一个：已有任务时再开始不会新开，也不会覆盖已有记录', () => {
    const { add } = runtimeOf(never);
    add.begin(BEGIN);

    expect(
      add.begin({ ...BEGIN, requestId: 'req-add-2', spec: '@acme/other' }),
    ).toBe(false);
    expect(add.current()?.requestId).toBe(BEGIN.requestId);
  });

  it('★ 上一个任务已落定或失败时，新的安装可以直接开始并替换它', () => {
    const { add } = runtimeOf(never);
    add.begin(BEGIN);
    add.settle(BEGIN.requestId, OUTCOME);

    expect(
      add.begin({ ...BEGIN, requestId: 'req-add-2', spec: '@acme/other' }),
    ).toBe(true);
    expect(add.current()).toMatchObject({
      requestId: 'req-add-2',
      spec: '@acme/other',
      phase: 'installing',
    });

    add.fail('req-add-2', { message: '失败' });
    expect(
      add.begin({ ...BEGIN, requestId: 'req-add-3', spec: '@acme/third' }),
    ).toBe(true);
    expect(add.current()).toMatchObject({
      requestId: 'req-add-3',
      spec: '@acme/third',
      phase: 'installing',
    });
  });

  it('★ 刷新后认领在途安装：任务回来，落定补一条完成提示', async () => {
    const { runtime, add, toasts, refresh } = runtimeOf(async () => settledPayload());

    expect(
      add.adopt({
        requestId: BEGIN.requestId,
        spec: BEGIN.spec,
        since: 900,
        texts: {
          done: '装好了',
          failed: '没装上',
          viewDone: '模块已安装',
          partial: '缺依赖',
          viewPartial: '缺依赖',
        },
      }),
    ).toBe(true);
    expect(add.current()).toMatchObject({
      requestId: BEGIN.requestId,
      spec: BEGIN.spec,
      phase: 'installing',
    });
    expect(marketTransientFacts().pending).toMatchObject({
      action: 'install',
      requestId: BEGIN.requestId,
    });

    await runtime.reconcile();
    expect(add.current()).toMatchObject({ phase: 'settled' });
    expect(toasts).toEqual(['装好了']);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('★ 已经有任务时不认领第二条，避免覆盖', () => {
    const { add } = runtimeOf(never);
    add.begin(BEGIN);

    expect(add.adopt({ requestId: 'req-add-2', spec: '@acme/other', since: 800 })).toBe(false);
    expect(add.current()?.requestId).toBe(BEGIN.requestId);
  });

  it('★ 落定成功 → 释放任务与锁、补一条提示、刷新宿主事实；再对账不会重复提示', async () => {
    const { runtime, add, toasts, refresh } = runtimeOf(async () => settledPayload());
    add.begin(BEGIN);

    add.settle(BEGIN.requestId, OUTCOME);

    expect(add.current()).toMatchObject({ phase: 'settled', outcome: OUTCOME });
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([BEGIN.doneText]);
    expect(refresh).toHaveBeenCalledTimes(1);

    await runtime.reconcile();
    expect(toasts).toEqual([BEGIN.doneText]);
  });

  it('★ 落定失败 → 失败详情与待批准构建脚本留在任务里，切走回来还能重试', () => {
    const { add, toasts } = runtimeOf(never);
    add.begin(BEGIN);

    add.fail(BEGIN.requestId, {
      message: '安装脚本被拦住了',
      detail: 'build-blocked',
      pendingBuilds: ['esbuild', 'sharp'],
    });

    expect(add.current()).toMatchObject({
      phase: 'failed',
      failure: { message: '安装脚本被拦住了', pendingBuilds: ['esbuild', 'sharp'] },
    });
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([BEGIN.failedText]);
  });

  it('★ 取消安装落定 → 结果留在任务里，不弹「模块已安装」', () => {
    const { add, toasts } = runtimeOf(never);
    add.begin(BEGIN);
    add.view(BEGIN.requestId);

    add.settle(BEGIN.requestId, {
      ...OUTCOME,
      change: {
        application: 'cancelled',
        stage: 'install',
        changed: false,
        target: '@acme/widgets',
      },
    });

    expect(add.current()).toMatchObject({
      phase: 'settled',
      outcome: { change: { application: 'cancelled' } },
    });
    expect(toasts).toEqual([]);
  });

  it('★ 失败结果落定 → 不弹「模块已安装」，不在结果屏前时弹失败提示', () => {
    const failedOutcome: MarketAddTaskOutcome = {
      ...OUTCOME,
      change: {
        application: 'failed',
        stage: 'install',
        changed: false,
        target: '@acme/widgets',
      },
    };
    const viewing = runtimeOf(never);
    viewing.add.begin(BEGIN);
    viewing.add.view(BEGIN.requestId);
    viewing.add.settle(BEGIN.requestId, failedOutcome);
    expect(viewing.toasts).toEqual([]);

    const away = runtimeOf(never);
    away.add.begin(BEGIN);
    away.add.settle(BEGIN.requestId, failedOutcome);
    expect(away.toasts).toEqual([BEGIN.failedText]);
    expect(away.toastKinds).toEqual(['warning']);
  });

  it('★ 部分成功落定：不喊安装完成，弹部分成功提示并指向安装任务', () => {
    const partialOutcome: MarketAddTaskOutcome = {
      ...OUTCOME,
      supply: { state: 'failed', reason: '命令失败', need: { kind: 'lib', name: 'opencli-workflow' } },
    };
    const partialTexts = {
      ...BEGIN,
      partialText: '「@acme/widgets」已安装，但有依赖没装上',
      viewPartialText: '模块已安装，但有依赖没装上',
    };
    const away = runtimeOf(never);
    away.add.begin(partialTexts);
    away.add.settle(BEGIN.requestId, partialOutcome);
    expect(away.toasts).toEqual([partialTexts.partialText]);
    expect(away.toastKinds).toEqual(['warning']);
    expect(away.add.current()).toMatchObject({ phase: 'settled', outcome: partialOutcome });
    expect(addTaskStatusOf(away.add.current() as never)).toBe('partial');

    const viewing = runtimeOf(never);
    viewing.add.begin(partialTexts);
    viewing.add.view(BEGIN.requestId);
    viewing.add.settle(BEGIN.requestId, partialOutcome);
    expect(viewing.toasts).toEqual([partialTexts.viewPartialText]);
    expect(viewing.toastKinds).toEqual(['warning']);
  });

  it('★ 部分成功重试成功后：供给结论翻成 installed，状态回已完成，不再弹缺依赖提示', () => {
    const partialOutcome: MarketAddTaskOutcome = {
      ...OUTCOME,
      supply: { state: 'failed', reason: '命令失败', need: { kind: 'lib', name: 'opencli-workflow' } },
    };
    const { add, toasts, refresh } = runtimeOf(never);
    add.begin({ ...BEGIN, partialText: '缺依赖提示', viewPartialText: '缺依赖提示' });
    add.settle(BEGIN.requestId, partialOutcome);
    expect(addTaskStatusOf(add.current() as never)).toBe('partial');

    add.recoverSupply(BEGIN.requestId, { state: 'installed' });

    expect(add.current()).toMatchObject({
      requestId: BEGIN.requestId,
      spec: BEGIN.spec,
      phase: 'settled',
      outcome: { ...partialOutcome, supply: { state: 'installed' } },
    });
    expect(addTaskStatusOf(add.current() as never)).toBe('settled');
    expect(toasts).toEqual(['缺依赖提示']);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('★ 失败与取消落定不会用上部分成功文案', () => {
    const texts = { ...BEGIN, partialText: '缺依赖提示', viewPartialText: '缺依赖提示' };
    const failed = runtimeOf(never);
    failed.add.begin(texts);
    failed.add.settle(BEGIN.requestId, {
      ...OUTCOME,
      change: { ...OUTCOME.change, application: 'failed' },
    });
    expect(failed.toasts).toEqual([BEGIN.failedText]);

    const cancelled = runtimeOf(never);
    cancelled.add.begin(texts);
    cancelled.add.view(BEGIN.requestId);
    cancelled.add.settle(BEGIN.requestId, {
      ...OUTCOME,
      change: { ...OUTCOME.change, application: 'cancelled' },
    });
    expect(cancelled.toasts).toEqual([]);
  });

  it('★ 任务状态按结果分：成功、失败、取消不都算已完成', () => {
    expect(addTaskStatusOf({ phase: 'installing' } as never)).toBe('installing');
    expect(addTaskStatusOf({ phase: 'failed' } as never)).toBe('failed');
    expect(addTaskStatusOf({ phase: 'settled', outcome: OUTCOME } as never)).toBe('settled');
    expect(
      addTaskStatusOf({
        phase: 'settled',
        outcome: { ...OUTCOME, supply: { state: 'failed', reason: '缺依赖' } },
      } as never),
    ).toBe('partial');
    expect(
      addTaskStatusOf({
        phase: 'settled',
        outcome: { ...OUTCOME, change: { ...OUTCOME.change, application: 'failed' } },
      } as never),
    ).toBe('failed');
    expect(
      addTaskStatusOf({
        phase: 'settled',
        outcome: { ...OUTCOME, change: { ...OUTCOME.change, application: 'cancelled' } },
      } as never),
    ).toBe('cancelled');
    expect(
      addTaskStatusOf({
        phase: 'settled',
        outcome: { ...OUTCOME, change: { ...OUTCOME.change, application: 'overridden' } },
      } as never),
    ).toBe('overridden');
  });

  it('★ 人正看着任务时落定就不弹迟到提示', () => {
    const { add, toasts } = runtimeOf(never);
    add.begin(BEGIN);
    add.view(BEGIN.requestId);
    add.settle(BEGIN.requestId, OUTCOME);

    expect(toasts).toEqual([BEGIN.viewDoneText]);
    add.settle(BEGIN.requestId, OUTCOME);
    add.clear();
    expect(toasts).toEqual([BEGIN.viewDoneText]);
  });

  it('★ 关掉结果屏 = 结束任务：入口恢复「添加模块」，锁一并释放', () => {
    const { add } = runtimeOf(never);
    add.begin(BEGIN);
    add.settle(BEGIN.requestId, OUTCOME);

    add.clear();

    expect(add.current()).toBeNull();
    expect(marketTransientFacts().pending).toBeNull();
  });

  it('★ 宿主已经不记得这条请求（终态被 prune）→ 安静释放任务、重读事实、不弹结论', async () => {
    const { add, toasts, refresh } = runtimeOf(async () => ({ state: 'unknown' }));
    add.begin(BEGIN);

    add.markUnresponsive(BEGIN.requestId);
    await flush();

    expect(add.current()).toBeNull();
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([]);
    expect(refresh).toHaveBeenCalled();
  });

  it('★ 离开期间装好了：对账拿到终态 → 结果留在任务里（含版本），补一条提示', async () => {
    const { add, toasts } = runtimeOf(async () => settledPayload());
    add.begin(BEGIN);

    add.markUnresponsive(BEGIN.requestId);
    await flush();

    expect(add.current()).toMatchObject({
      phase: 'settled',
      late: { version: '1.2.0', application: 'applied' },
    });
    expect(toasts).toEqual([BEGIN.doneText]);
  });

  it('★ 对账失败不落结论：任务保持安装中，不弹成功也不弹失败', async () => {
    const { add, toasts } = runtimeOf(async () => {
      throw new Error('host down');
    });
    add.begin(BEGIN);

    add.markUnresponsive(BEGIN.requestId);
    await flush();

    expect(add.current()?.phase).toBe('installing');
    expect(toasts).toEqual([]);
  });
});

describe('刷新后从宿主 journal 找可认领的添加安装', () => {
  const entry = (over: Partial<ActivityEntry> = {}): ActivityEntry => ({
    requestId: 'r-add',
    target: 'spec:@acme/widgets',
    kind: 'installing',
    status: 'working',
    landing: 'roster',
    startedAt: 900,
    ...over,
  });
  const snapshot = (activity: readonly ActivityEntry[]): MarketJournalSnapshot => ({
    revision: 1,
    epoch: 'e1',
    serverNow: 1_000,
    activity: [...activity],
    reads: [],
    restartRequired: [],
  });

  it('★ 只认 spec 上正在跑的安装，认最新那条', () => {
    expect(adoptableAddOf(snapshot([entry()]))).toEqual({
      requestId: 'r-add',
      spec: '@acme/widgets',
      since: 900,
    });
    expect(
      adoptableAddOf(snapshot([entry(), entry({ requestId: 'r-new', startedAt: 950 })])),
    ).toMatchObject({ requestId: 'r-new' });
    expect(adoptableAddOf(snapshot([entry({ label: 'ArgoCD' })]))).toMatchObject({
      name: 'ArgoCD',
    });
  });

  it('★ 单元目标、更新、已中断都不认领', () => {
    expect(adoptableAddOf(snapshot([entry({ target: 'unit:a' })]))).toBeNull();
    expect(adoptableAddOf(snapshot([entry({ kind: 'updating' })]))).toBeNull();
    expect(adoptableAddOf(snapshot([entry({ status: 'interrupted' })]))).toBeNull();
  });

  it('★ 卸载进行中从 journal 接回行动作，spec 安装留给添加任务', () => {
    expect(
      adoptableActionsOf(snapshot([entry({ target: 'unit:argocd', kind: 'removing' })])),
    ).toEqual([
      {
        requestId: 'r-add',
        target: 'unit:argocd',
        action: 'uninstall',
        kind: 'removing',
        since: 900,
      },
    ]);
    expect(
      adoptableActionsOf(
        snapshot([entry({ target: 'unit:argocd', kind: 'removing', label: 'ArgoCD' })]),
      ),
    ).toMatchObject([{ label: 'ArgoCD' }]);
    expect(
      adoptableActionsOf(snapshot([entry({ target: 'plugin:@p/x', kind: 'removing' })])),
    ).toEqual([
      {
        requestId: 'r-add',
        target: 'plugin:@p/x',
        action: 'uninstall-plugin',
        kind: 'removing',
        since: 900,
        pkg: '@p/x',
      },
    ]);
    expect(
      adoptableActionsOf(snapshot([entry({ target: 'spec:@acme/widgets', kind: 'installing' })])),
    ).toEqual([]);
  });

  it('★ 接回的共享依赖动作保留 origin', () => {
    const actions = adoptableActionsOf(
      snapshot([
        entry({
          target: 'shared:lib:foo',
          kind: 'updating-deps',
          origin: 'argocd',
          landing: 'shared',
        }),
      ]),
    );

    expect(actions).toEqual([
      {
        requestId: 'r-add',
        target: 'shared:lib:foo',
        action: 'update-dependency',
        kind: 'updating-deps',
        since: 900,
        origin: 'argocd',
      },
    ]);
  });

  it('★ 更新、迁移与取消提醒也按 kind/target 折叠出动作，不还原具体身份', () => {
    const actions = adoptableActionsOf(
      snapshot([
        entry({ requestId: 'r1', target: 'unit:argocd', kind: 'updating' }),
        entry({ requestId: 'r2', target: 'plugin:@p/x', kind: 'updating' }),
        entry({ requestId: 'r3', target: 'workbench:self', kind: 'updating' }),
        entry({ requestId: 'r4', target: 'shared:lib:foo', kind: 'updating-deps' }),
        entry({ requestId: 'r5', target: 'unit:argocd', kind: 'updating-deps' }),
        entry({ requestId: 'r6', target: 'workbench:self', kind: 'migrating' }),
        entry({ requestId: 'r7', target: 'followup:f1', kind: 'dismissing' }),
      ]),
    );

    expect(actions.map((one) => [one.requestId, one.action])).toEqual([
      ['r1', 'update'],
      ['r2', 'update-plugin'],
      ['r3', 'update-workbench'],
      ['r4', 'update-dependency'],
      ['r5', 'update'],
      ['r6', 'migrate-workbench'],
      ['r7', 'dismiss-followup'],
    ]);
  });

  it('★ 接回的行动作用当前语言补一条落定提示', () => {
    const t = ((key: string, params?: Readonly<Record<string, string>>) =>
      key + ':' + (params?.['name'] ?? '')) as Translate;

    expect(
      actionToastOf(
        { requestId: 'r1', target: 'unit:argocd', action: 'uninstall', kind: 'removing', since: 1 },
        t,
      ),
    ).toBe('panels.market.toastUninstalled:argocd');
    expect(
      actionToastOf(
        { requestId: 'r2', target: 'spec:@p/widgets', action: 'update', kind: 'updating', since: 1 },
        t,
      ),
    ).toBe('panels.market.toastDepsUpdated:@p/widgets');
    expect(
      actionToastOf(
        { requestId: 'r3', target: 'plugin:@p/x', action: 'update-plugin', kind: 'updating', since: 1 },
        t,
      ),
    ).toBe('panels.market.toastUpdated:@p/x');
    expect(
      actionToastOf(
        {
          requestId: 'r4',
          target: 'workbench:self',
          action: 'migrate-workbench',
          kind: 'migrating',
          since: 1,
        },
        t,
      ),
    ).toBeUndefined();
  });

  it('★ 接回的添加任务用包名拼完成/失败/查看提示', () => {
    const t = ((key: string, params?: Readonly<Record<string, string>>) =>
      key + ':' + (params?.['name'] ?? '')) as Translate;
    expect(
      addTaskTextsOf(
        {
          requestId: 'r1',
          spec: 'git+ssh://git@host/repo.git#abc&path:/artifacts/@p/widgets',
          name: 'ArgoCD',
          since: 1,
        },
        t,
      ),
    ).toEqual({
      done: 'panels.market.add.taskDoneToast:ArgoCD',
      failed: 'panels.market.add.taskFailedToast:ArgoCD',
      partial: 'panels.market.add.taskPartialToast:ArgoCD',
      viewDone: 'panels.market.toastModuleInstalled:',
      viewPartial: 'panels.market.toastModulePartial:',
    });
    expect(
      addTaskTextsOf(
        {
          requestId: 'r2',
          spec: 'git+ssh://git@host/repo.git#abc&path:/artifacts/@p/widgets',
          since: 1,
        },
        t,
      ),
    ).toEqual({
      done: 'panels.market.add.taskDoneToastNoName:',
      failed: 'panels.market.add.taskFailedToastNoName:',
      partial: 'panels.market.add.taskPartialToastNoName:',
      viewDone: 'panels.market.toastModuleInstalled:',
      viewPartial: 'panels.market.toastModulePartial:',
    });
  });
});

describe('加任务台账：动作失败提示 actionFailure', () => {
  function bareAdd() {
    return createMarketAddTask({
      reconcile: () => undefined,
      toast: () => undefined,
      refresh: () => undefined,
      now: () => 1_000,
    });
  }

  it('★ actionFailure 只写当前匹配的任务，清空与写都通知；不匹 requestId 不写', () => {
    const add = bareAdd();
    let hits = 0;
    add.subscribe(() => {
      hits += 1;
    });
    add.begin(BEGIN);
    expect(add.current()?.actionFailure).toBeNull();
    hits = 0;

    add.actionFailure('other', { message: '不该写进去' });
    expect(hits).toBe(0);
    expect(add.current()?.actionFailure).toBeNull();

    add.actionFailure('req-add-1', { message: '取消失败' });
    expect(hits).toBe(1);
    expect(add.current()?.actionFailure).toEqual({ message: '取消失败' });

    add.actionFailure('req-add-1', null);
    expect(hits).toBe(2);
    expect(add.current()?.actionFailure).toBeNull();
  });

  it('★ 落定保留动作失败提示，新任务开始归零', () => {
    const add = bareAdd();
    add.begin(BEGIN);
    add.actionFailure('req-add-1', { message: '取消失败' });
    add.settle('req-add-1', OUTCOME);
    expect(add.current()?.phase).toBe('settled');
    expect(add.current()?.actionFailure).toEqual({ message: '取消失败' });

    expect(add.begin({ ...BEGIN, requestId: 'req-add-2' })).toBe(true);
    expect(add.current()?.actionFailure).toBeNull();
  });
});
