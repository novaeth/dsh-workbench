import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketActionPayload } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { MARKET_ACTION_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { Translate, WriteOutcome } from '@dsh-workbench/shared';
import { KEEP_MS, createMarketJournal, type MarketJournal } from '@/shared/api/host/market/market-journal';
import { emptyMarketFacts } from '@/shared/api/host/__tests__/market-facts-fixture';
import { dispatchMarket } from '../model/market-routes/market-dispatch';
import { withMarketJournal } from '../model/market-transaction/market-journal-write';
import { landingAttemptsOf } from '../model/market-transaction/market-landing';
import { marketActionRoutes } from '../model/market-routes/market-action-routes';
import type { MarketService } from '../model/market-routes/market';
import {
  createMarketActionRuntime,
  dequeueMarketToast,
  marketToasts,
  pushMarketToast,
} from '@/app/layouts/market/market-state/market-action-runtime';
import { marketActOf } from '@/app/layouts/market/market-state/market-act';
import {
  createMarketTransientRuntime,
  installMarketTransientRuntime,
  marketTransientFacts,
  setMarketConfirming,
  setMarketFailed,
  setMarketNotice,
  setMarketPending,
} from '@/app/layouts/market/market-state/market-transient-state';
import { toastTextOf } from '@/app/layouts/market/market-rows/market-view-text';

const facts = emptyMarketFacts();
const NOW = 1_000;

const t = ((key: string, params?: Record<string, string>): string =>
  params === undefined ? key : `${key}:${Object.values(params).join(',')}`) as unknown as Translate;

interface Timer {
  readonly id: number;
  readonly ms: number;
  readonly run: () => void;
}

interface HarnessOptions {
  readonly failFirst?: number | undefined;
}

function harness(journal: MarketJournal, options: HarnessOptions = {}) {
  const toasts: string[] = [];
  const queries: string[] = [];
  const timers: Timer[] = [];
  const refreshes = { count: 0 };
  const route = marketActionRoutes(journal.query)[MARKET_ACTION_ROUTE];
  let failures = options.failFirst ?? 0;
  let seq = 0;
  const runtime = createMarketActionRuntime({
    query: async (requestId) => {
      queries.push(requestId);
      if (failures > 0) {
        failures -= 1;
        throw new Error('transport');
      }
      const answer = (await route(new URLSearchParams({ requestId }))) as MarketActionPayload & {
        readonly ok: true;
      };
      return { state: answer.state, ...(answer.entry === undefined ? {} : { entry: answer.entry }) };
    },
    toast: (text) => {
      toasts.push(text);
      pushMarketToast(text);
    },
    refresh: () => {
      refreshes.count += 1;
    },
    after: (ms, run) => {
      seq += 1;
      timers.push({ id: seq, ms, run });
      return seq;
    },
    cancel: (id) => {
      const at = timers.findIndex((timer) => timer.id === id);
      if (at >= 0) timers.splice(at, 1);
    },
    now: () => NOW,
  });
  return { runtime, toasts, queries, timers, refreshes };
}

function land(journal: MarketJournal, at = Date.now() + 1_000): void {
  const reads = landingAttemptsOf(journal.query.landingView(), at);
  journal.landing.open(reads, at);
  journal.landing.conclude(
    reads.map((read) => ({ read, outcome: 'landed' as const })),
    at,
  );
}

function updateMarket(journal: MarketJournal, run: () => Promise<unknown> = async () => ({ unit: 'argos' })): MarketService {
  return withMarketJournal({ update: run } as unknown as MarketService, journal.write);
}

async function dispatchUpdate(journal: MarketJournal, requestId: string, unit = 'argos'): Promise<void> {
  await dispatchMarket(updateMarket(journal), { action: 'update', unit, requestId, verb: 'update' });
}

function pendingOf(requestId: string, id = 'argos'): void {
  setMarketPending({ id, action: 'update', since: NOW, requestId });
}

function beginOf(runtime: ReturnType<typeof harness>['runtime'], requestId: string, action: 'update' | 'update-workbench' = 'update', target = 'unit:argos'): void {
  runtime.begin([{ requestId, target, action }], toastTextOf(action, 'argos', t));
}

describe('市场动作运行时 × 真 journal：按 requestId 对账', () => {
  beforeEach(() => {
    installMarketTransientRuntime(createMarketTransientRuntime());
    while (marketToasts().length > 0) dequeueMarketToast();
  });

  it('★ 页面卸载期间落定：回来释放，提示只弹一次', async () => {
    const journal = createMarketJournal();
    await dispatchUpdate(journal, 'req-1');
    const { runtime, toasts } = harness(journal);
    pendingOf('req-1');
    beginOf(runtime, 'req-1');
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    expect(marketTransientFacts().pending).not.toBeNull();
    land(journal);
    await runtime.reconcile();
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toHaveLength(1);
    await runtime.reconcile();
    expect(toasts).toHaveLength(1);
    expect(marketToasts()).toHaveLength(1);
    runtime.dispose();
  });

  it('动作还在跑：保持登记与页面锁，不落结论', async () => {
    const journal = createMarketJournal();
    await dispatchUpdate(journal, 'req-2');
    const { runtime, toasts } = harness(journal);
    pendingOf('req-2');
    beginOf(runtime, 'req-2');
    await runtime.reconcile();
    expect(marketTransientFacts().pending).toMatchObject({ requestId: 'req-2' });
    expect(toasts).toEqual([]);
    runtime.dispose();
  });

  it('★ 终态被 prune（查询 unknown）：安静释放、不弹结论、重读列表', async () => {
    const journal = createMarketJournal();
    await dispatchUpdate(journal, 'req-3');
    land(journal);
    journal.store.prune(Date.now() + KEEP_MS + 1);
    expect(journal.query.snapshot(facts).activity).toHaveLength(0);
    const { runtime, toasts, refreshes } = harness(journal);
    pendingOf('req-3');
    beginOf(runtime, 'req-3');
    await runtime.reconcile();
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([]);
    expect(refreshes.count).toBe(1);
    runtime.dispose();
  });

  it('★ 失败终态：释放锁、不弹成功；失败留在宿主事实里', async () => {
    const journal = createMarketJournal();
    const market = updateMarket(journal, async () => {
      throw new Error('boom');
    });
    await expect(
      dispatchMarket(market, { action: 'update', unit: 'argos', requestId: 'req-4', verb: 'update' }),
    ).rejects.toThrow('boom');
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ requestId: 'req-4', status: 'failed' });
    const { runtime, toasts } = harness(journal);
    pendingOf('req-4');
    beginOf(runtime, 'req-4');
    await runtime.reconcile();
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([]);
    runtime.dispose();
  });

  it('★ 待重启终态：提示一次，重启要求留在宿主事实里', async () => {
    const journal = createMarketJournal();
    await dispatchUpdate(journal, 'req-5');
    land(journal);
    journal.write.restartRequired({ target: 'unit:argos', kind: 'module', requestId: 'req-5', reason: 'applied' });
    const { runtime, toasts } = harness(journal);
    pendingOf('req-5');
    beginOf(runtime, 'req-5');
    await runtime.reconcile();
    await runtime.reconcile();
    expect(toasts).toEqual([toastTextOf('update', 'argos', t)]);
    expect(journal.query.snapshot(facts).restartRequired).toMatchObject([{ target: 'unit:argos', state: 'pending' }]);
    runtime.dispose();
  });

  it('★ 对账请求失败：保持、按退避重试；重试成功后落定', async () => {
    const journal = createMarketJournal();
    await dispatchUpdate(journal, 'req-6');
    land(journal);
    const { runtime, toasts, timers } = harness(journal, { failFirst: 1 });
    pendingOf('req-6');
    beginOf(runtime, 'req-6');
    await runtime.reconcile();
    expect(marketTransientFacts().pending).not.toBeNull();
    expect(toasts).toEqual([]);
    const retry = timers.find((timer) => timer.ms === 500);
    expect(retry).toBeDefined();
    retry?.run();
    await vi.waitFor(() => {
      expect(marketTransientFacts().pending).toBeNull();
    });
    expect(toasts).toHaveLength(1);
    runtime.dispose();
  });

  it('批量：还有一条在跑就先不放锁；全部落定才出一条汇总', async () => {
    const journal = createMarketJournal();
    await dispatchUpdate(journal, 'req-a', 'a');
    await dispatchUpdate(journal, 'req-b', 'b');
    const { runtime, toasts } = harness(journal);
    setMarketPending({ id: 'unit:a', action: 'update', since: NOW, targets: ['unit:b'], batch: 2, requestIds: ['req-a', 'req-b'] });
    runtime.begin(
      [
        { requestId: 'req-a', target: 'unit:a', action: 'update' },
        { requestId: 'req-b', target: 'unit:b', action: 'update' },
      ],
      toastTextOf('update', undefined, t, 2),
    );
    const at = Date.now() + 1_000;
    const reads = landingAttemptsOf(journal.query.landingView(), at);
    journal.landing.open(reads, at);
    journal.landing.conclude(
      reads.filter((read) => read.target === 'unit:a').map((read) => ({ read, outcome: 'landed' as const })),
      at,
    );
    await runtime.reconcile();
    expect(marketTransientFacts().pending).not.toBeNull();
    expect(toasts).toEqual([]);
    journal.landing.conclude(
      reads.filter((read) => read.target === 'unit:b').map((read) => ({ read, outcome: 'landed' as const })),
      at,
    );
    await runtime.reconcile();
    expect(marketTransientFacts().pending).toBeNull();
    expect(toasts).toEqual([toastTextOf('update', undefined, t, 2)]);
    runtime.dispose();
  });

  it('★ 批量部分失败：页面文案说清几条失败，运行时不弹成功', async () => {
    const { runtime, toasts } = harness(createMarketJournal());
    const send = async (body: Record<string, unknown>): Promise<WriteOutcome<unknown>> => {
      const unit = String(body.unit ?? body.name ?? '');
      if (unit === 'b') {
        return { ok: false, message: 'boom', journaled: true, requestId: String(body.requestId) };
      }
      return { ok: true, value: { unit } };
    };
    const act = marketActOf({
      t,
      rowOf: () => undefined,
      seats: {
        setPending: setMarketPending,
        setHeld: () => undefined,
        setConfirming: setMarketConfirming,
        setFailed: setMarketFailed,
        setNotice: setMarketNotice,
      },
      send,
      onChanged: () => undefined,
      runtime,
    });
    await act.many(['a', 'b'], 'update');
    expect(marketTransientFacts().pending).toBeNull();
    expect(marketTransientFacts().failed?.message).toBe(
      t('panels.market.batchPartial', { failed: '1', total: '2' }),
    );
    await runtime.reconcile();
    expect(toasts).toEqual([]);
    runtime.dispose();
  });

  it('★ 工作台自更新：由自更新收尾，运行时不重复弹', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      { updateWorkbench: async () => ({ change: { application: 'applied' } }) } as unknown as MarketService,
      journal.write,
    );
    await dispatchMarket(market, {
      action: 'update-workbench',
      name: '@dsh-workbench/core',
      requestId: 'req-w',
      verb: 'update-workbench',
    });
    const { runtime, toasts, queries } = harness(journal);
    setMarketPending({ id: 'workbench:self', action: 'update-workbench', since: NOW, requestId: 'req-w' });
    runtime.begin([{ requestId: 'req-w', target: 'workbench:self', action: 'update-workbench' }], toastTextOf('update-workbench', undefined, t));
    runtime.release(['req-w']);
    setMarketPending(null);
    await runtime.reconcile();
    expect(queries).toEqual([]);
    expect(toasts).toEqual([]);
    runtime.dispose();
  });
});