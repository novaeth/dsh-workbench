import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketActionPayload } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  consumeMarketToast,
  createMarketActionRuntime,
  dequeueMarketToast,
  marketToasts,
  pushMarketToast,
  subscribeMarketToasts,
  type MarketActionRuntimeDeps,
} from '../../market/market-state/market-action-runtime';
import { createMarketToastRuntime, installMarketToastRuntime } from '../../market/market-state/market-action-toast';
import { currentToast } from '../../market/market-state/market-toast';
import {
  createMarketTransientRuntime,
  installMarketTransientRuntime,
  marketTransientFacts,
  setMarketPending,
} from '../../market/market-state/market-transient-state';

type Answer = MarketActionPayload | 'throw';

function payloadOf(status: 'succeeded' | 'failed', requestId = 'r1'): MarketActionPayload {
  return {
    state: 'settled',
    entry: {
      requestId,
      target: 'unit:a',
      kind: 'updating',
      status,
      landing: 'version',
      startedAt: 1,
    },
  };
}

function runtimeOf(answers: Record<string, Answer>) {
  const toasts: string[] = [];
  const queries: string[] = [];
  const refreshes: number[] = [];
  const timers: Array<{ readonly id: number; readonly run: () => void }> = [];
  let seq = 0;
  const deps: MarketActionRuntimeDeps = {
    query: async (requestId) => {
      queries.push(requestId);
      const answer = answers[requestId];
      if (answer === undefined || answer === 'throw') throw new Error('transport');
      return answer;
    },
    toast: (text) => toasts.push(text),
    refresh: () => refreshes.push(Date.now()),
    after: (_ms, run) => {
      seq += 1;
      timers.push({ id: seq, run });
      return seq;
    },
    cancel: () => undefined,
    now: () => 1,
  };
  return { runtime: createMarketActionRuntime(deps), toasts, queries, refreshes, timers };
}

describe('市场动作运行时：按 requestId 对账三档', () => {
  beforeEach(() => {
    installMarketToastRuntime(createMarketToastRuntime());
    installMarketTransientRuntime(createMarketTransientRuntime());
  });

  it('在跑 → 保持登记与页面锁，不弹提示', async () => {
    const { runtime, toasts } = runtimeOf({ r1: { state: 'in-flight' } });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).toMatchObject({ requestId: 'r1' });
    runtime.dispose();
  });

  it('落定成功 → 释放页面锁，提示只弹一次', async () => {
    const { runtime, toasts } = runtimeOf({ r1: payloadOf('succeeded') });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    await runtime.reconcile();
    expect(toasts).toEqual(['已更新']);
    expect(marketTransientFacts().pending).toBeNull();
    runtime.dispose();
  });

  it('落定失败 → 释放页面锁，不弹成功提示', async () => {
    const { runtime, toasts } = runtimeOf({ r1: payloadOf('failed') });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).toBeNull();
    runtime.dispose();
  });

  it('查无此请求 → 安静释放、不落结论，并重读列表', async () => {
    const { runtime, toasts, refreshes } = runtimeOf({ r1: { state: 'unknown' } });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(refreshes).toHaveLength(1);
    expect(marketTransientFacts().pending).toBeNull();
    expect(marketTransientFacts().failed).toBeNull();
    runtime.dispose();
  });

  it('对账连续失败 → 一直保持「结果未知」：不弹提示、不落失败卡', async () => {
    const { runtime, toasts } = runtimeOf({ r1: 'throw' });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    for (let round = 0; round < 3; round += 1) await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).toMatchObject({ requestId: 'r1' });
    expect(marketTransientFacts().failed).toBeNull();
    runtime.dispose();
  });

  it('对账连续失败 → 重试有上限：用尽后不再排新的一次，在途仍保持', async () => {
    const { runtime, toasts, timers } = runtimeOf({ r1: 'throw' });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    let rounds = 0;
    while (timers.length > 0 && rounds < 20) {
      const timer = timers.shift();
      timer?.run();
      await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
      rounds += 1;
    }
    expect(rounds).toBe(6);
    expect(timers).toHaveLength(0);
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).toMatchObject({ requestId: 'r1' });
    runtime.dispose();
  });

  it('对账本身失败（网络）→ 保留在途，不当成结论', async () => {
    const { runtime, toasts } = runtimeOf({ r1: 'throw' });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).toMatchObject({ requestId: 'r1' });
    runtime.dispose();
  });

  it('批量：仍有一条在跑就不放锁、不提示；全部落定才出一条汇总', async () => {
    const answers: Record<string, Answer> = {
      r1: payloadOf('succeeded', 'r1'),
      r2: { state: 'in-flight' },
    };
    const { runtime, toasts } = runtimeOf(answers);
    setMarketPending({
      id: 'a',
      action: 'update-bundle',
      since: 1,
      targets: ['b'],
      batch: 2,
      requestIds: ['r1', 'r2'],
    });
    runtime.begin(
      [
        { requestId: 'r1', target: 'a', action: 'update-bundle' },
        { requestId: 'r2', target: 'b', action: 'update-bundle' },
      ],
      '已更新 2 个',
    );
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).not.toBeNull();
    answers.r2 = payloadOf('succeeded', 'r2');
    await runtime.reconcile();
    expect(toasts).toEqual(['已更新 2 个']);
    expect(marketTransientFacts().pending).toBeNull();
    runtime.dispose();
  });

  it('别的登记项不影响本页面的锁（各自身份）', async () => {
    const { runtime, toasts } = runtimeOf({ r9: payloadOf('succeeded', 'r9') });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r2' });
    runtime.begin([{ requestId: 'r9', target: 'z', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    expect(toasts).toEqual(['已更新']);
    expect(marketTransientFacts().pending).toMatchObject({ requestId: 'r2' });
    runtime.dispose();
  });

  it('release 之后不再对账这条动作', async () => {
    const { runtime, queries } = runtimeOf({ r1: payloadOf('succeeded') });
    setMarketPending({ id: 'a', action: 'update-bundle', since: 1, requestId: 'r1' });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    runtime.release(['r1']);
    await runtime.reconcile();
    expect(queries).toEqual([]);
    runtime.dispose();
  });
});

describe('市场动作运行时：dispose 后安静', () => {
  beforeEach(() => {
    installMarketToastRuntime(createMarketToastRuntime());
    installMarketTransientRuntime(createMarketTransientRuntime());
  });

  it('dispose 之后不再查询、不再弹提示', async () => {
    const { runtime, queries, toasts } = runtimeOf({ r1: payloadOf('succeeded') });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    runtime.dispose();
    await runtime.reconcile();
    expect(queries).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it('入参空的动作不登记', async () => {
    const { runtime, queries } = runtimeOf({});
    runtime.begin([], undefined);
    await runtime.reconcile();
    expect(queries).toEqual([]);
    runtime.dispose();
  });

  it('要弹的提示由注入的 toast 承接（vi.fn 可计数）', async () => {
    const toast = vi.fn();
    const runtime = createMarketActionRuntime({
      query: async () => payloadOf('succeeded'),
      toast,
      refresh: () => undefined,
      after: () => 0,
      cancel: () => undefined,
      now: () => 1,
    });
    runtime.begin([{ requestId: 'r1', target: 'a', action: 'update-bundle' }], '已更新');
    await runtime.reconcile();
    expect(toast).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });
});

describe('提示队列：页面卸载期间也在，按入队顺序播', () => {
  it('入队 → 出队按顺序；订阅者收到变化', () => {
    while (marketToasts().length > 0) dequeueMarketToast();
    const seen: number[] = [];
    const off = subscribeMarketToasts(() => seen.push(marketToasts().length));
    pushMarketToast('A');
    pushMarketToast('B');
    expect(currentToast(marketToasts())?.text).toBe('A');
    dequeueMarketToast();
    expect(currentToast(marketToasts())?.text).toBe('B');
    expect(seen).toEqual([1, 2, 1]);
    off();
    while (marketToasts().length > 0) dequeueMarketToast();
  });

  it('离开面板时只消费正在展示的那条，没轮到的和离开期间新来的都留着', () => {
    while (marketToasts().length > 0) dequeueMarketToast();
    pushMarketToast('A');
    pushMarketToast('B');
    const shown = currentToast(marketToasts());
    consumeMarketToast(shown?.id ?? -1);
    expect(currentToast(marketToasts())?.text).toBe('B');
    consumeMarketToast(shown?.id ?? -1);
    expect(currentToast(marketToasts())?.text).toBe('B');
    pushMarketToast('C');
    expect(marketToasts().map((one) => one.text)).toEqual(['B', 'C']);
    while (marketToasts().length > 0) dequeueMarketToast();
  });
});
