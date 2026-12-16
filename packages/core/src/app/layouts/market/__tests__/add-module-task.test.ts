import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketActionPayload } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createMarketActionRuntime, type MarketAddTaskOutcome } from '../../rightbar/market-action-runtime';
import { marketTransientFacts, resetMarketTransient } from '../../rightbar/market-transient-state';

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
  const refresh = vi.fn();
  const runtime = createMarketActionRuntime({
    query,
    toast: (text) => toasts.push(text),
    refresh,
    after: () => 0,
    cancel: () => undefined,
    now: () => 1_000,
  });
  return { runtime, toasts, refresh };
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
  resetMarketTransient();
});

describe('添加模块：安装任务进市场动作运行时', () => {
  it('★ 开始安装 → 任务在运行时里，同时写进在途事实（行与页头那把锁）', () => {
    const { runtime } = runtimeOf(never);
    let notified = 0;
    runtime.subscribeAdd(() => {
      notified += 1;
    });

    expect(runtime.beginAdd(BEGIN)).toBe(true);

    expect(runtime.addTask()).toMatchObject({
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
    const { runtime } = runtimeOf(never);
    runtime.beginAdd(BEGIN);

    expect(
      runtime.beginAdd({ ...BEGIN, requestId: 'req-add-2', spec: '@acme/other' }),
    ).toBe(false);
    expect(runtime.addTask()?.requestId).toBe(BEGIN.requestId);
  });

  it('★ 落定成功 → 释放任务与锁、补一条提示、刷新宿主事实；再对账不会重复提示', async () => {
    const { runtime, toasts, refresh } = runtimeOf(async () => settledPayload());
    runtime.beginAdd(BEGIN);

    runtime.settleAdd(BEGIN.requestId, OUTCOME);

    expect(runtime.addTask()).toMatchObject({ phase: 'settled', outcome: OUTCOME });
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([BEGIN.doneText]);
    expect(refresh).toHaveBeenCalledTimes(1);

    await runtime.reconcile();
    expect(toasts).toEqual([BEGIN.doneText]);
  });

  it('★ 落定失败 → 失败详情与待批准构建脚本留在任务里，切走回来还能重试', () => {
    const { runtime, toasts } = runtimeOf(never);
    runtime.beginAdd(BEGIN);

    runtime.failAdd(BEGIN.requestId, {
      message: '安装脚本被拦住了',
      detail: 'build-blocked',
      pendingBuilds: ['esbuild', 'sharp'],
    });

    expect(runtime.addTask()).toMatchObject({
      phase: 'failed',
      failure: { message: '安装脚本被拦住了', pendingBuilds: ['esbuild', 'sharp'] },
    });
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([BEGIN.failedText]);
  });

  it('★ 人正看着任务时落定就不弹迟到提示', () => {
    const { runtime, toasts } = runtimeOf(never);
    runtime.beginAdd(BEGIN);
    runtime.viewAdd(BEGIN.requestId);
    runtime.settleAdd(BEGIN.requestId, OUTCOME);

    expect(toasts).toEqual([BEGIN.viewDoneText]);
    runtime.settleAdd(BEGIN.requestId, OUTCOME);
    runtime.clearAdd();
    expect(toasts).toEqual([BEGIN.viewDoneText]);
  });

  it('★ 关掉结果屏 = 结束任务：入口恢复「添加模块」，锁一并释放', () => {
    const { runtime } = runtimeOf(never);
    runtime.beginAdd(BEGIN);
    runtime.settleAdd(BEGIN.requestId, OUTCOME);

    runtime.clearAdd();

    expect(runtime.addTask()).toBeNull();
    expect(marketTransientFacts().pending).toBeNull();
  });

  it('★ 宿主已经不记得这条请求（终态被 prune）→ 安静释放任务、重读事实、不弹结论', async () => {
    const { runtime, toasts, refresh } = runtimeOf(async () => ({ state: 'unknown' }));
    runtime.beginAdd(BEGIN);

    runtime.markAddUnresponsive(BEGIN.requestId);
    await flush();

    expect(runtime.addTask()).toBeNull();
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([]);
    expect(refresh).toHaveBeenCalled();
  });

  it('★ 离开期间装好了：对账拿到终态 → 结果留在任务里（含版本），补一条提示', async () => {
    const { runtime, toasts } = runtimeOf(async () => settledPayload());
    runtime.beginAdd(BEGIN);

    runtime.markAddUnresponsive(BEGIN.requestId);
    await flush();

    expect(runtime.addTask()).toMatchObject({
      phase: 'settled',
      late: { version: '1.2.0', application: 'applied' },
    });
    expect(toasts).toEqual([BEGIN.doneText]);
  });

  it('★ 对账失败不落结论：任务保持安装中，不弹成功也不弹失败', async () => {
    const { runtime, toasts } = runtimeOf(async () => {
      throw new Error('host down');
    });
    runtime.beginAdd(BEGIN);

    runtime.markAddUnresponsive(BEGIN.requestId);
    await flush();

    expect(runtime.addTask()?.phase).toBe('installing');
    expect(toasts).toEqual([]);
  });
});
