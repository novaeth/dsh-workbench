import { describe, expect, it, vi } from 'vitest';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal';
import { createMarketJournal, emptyMarketFacts } from '@/shared/api/host/market/market-journal';
import { createMarketLanding, landingAttemptsOf } from '../model/market-transaction/market-landing';
import { toastTextOf } from '@/app/layouts/rightbar/market-rows/market-view-text';
import { withMarketJournal } from '../model/market-transaction/market-journal-write';
import { dispatchMarket } from '../model/market-routes/market-dispatch';
import type { MarketService } from '../model/market-routes/market';

const facts = emptyMarketFacts();
const t = ((key: string, params?: Record<string, string>) =>
  params === undefined ? key : `${key}:${params.name ?? ''}`) as never;

describe('市场动作事件端到端', () => {
  it('普通 update：requestId/verb 进 journal，落地后 succeeded，toast 说更新', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      { update: async () => ({ unit: 'argos' }) } as unknown as MarketService,
      journal.activity,
    );

    await dispatchMarket(market, {
      action: 'update',
      unit: 'argos',
      requestId: 'req-1',
      verb: 'update-deps',
    });

    const pending = journal.snapshot.snapshot(facts).activity[0];
    expect(pending).toMatchObject({
      requestId: 'req-1',
      verb: 'update-deps',
      target: 'unit:argos',
      status: 'awaiting-landing',
    });

    const at = Date.now() + 1000;
    const reads = landingAttemptsOf(journal.activity.landingView(), at);
    journal.activity.openLandingAttempts(reads, at);
    journal.activity.concludeLandingReads(
      reads.map((read) => ({ read, outcome: 'landed' as const })),
      at,
    );

    expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({
      status: 'succeeded',
      result: 'installed',
    });
    expect(toastTextOf('update', 'argos', t)).toBe('panels.market.toastDepsUpdated:argos');
  });

  it('★ 装依赖：install-deps 一路带到 journal，kind 落成 installing-deps', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      { install: async () => ({ unit: 'argos' }) } as unknown as MarketService,
      journal.activity,
    );

    await dispatchMarket(market, {
      action: 'install',
      unit: 'argos',
      requestId: 'req-deps',
      verb: 'install-deps',
    });

    expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({
      requestId: 'req-deps',
      target: 'unit:argos',
      kind: 'installing-deps',
      verb: 'install-deps',
      status: 'awaiting-landing',
    });
  });

  it('★ 模块显示名随动作写进 journal，刷新接回不丢', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      { install: async () => ({ unit: 'argos' }) } as unknown as MarketService,
      journal.activity,
    );

    await dispatchMarket(market, {
      action: 'install',
      unit: 'argos',
      requestId: 'req-label',
      verb: 'install-deps',
      label: 'ArgoCD',
    });

    expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({
      requestId: 'req-label',
      label: 'ArgoCD',
    });
  });

  it('update-bundle 回退模块路径：tagged 结果 + 同 requestId 只产生一条 activity', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      {
        updateBundle: async () => ({ kind: 'module' as const }),
        update: async () => ({ unit: 'argos' }),
      } as unknown as MarketService,
      journal.activity,
    );

    const result = await dispatchMarket(market, {
      action: 'update-bundle',
      unit: 'argos',
      requestId: 'req-b',
      verb: 'update',
    });

    expect(result).toMatchObject({ ok: true, action: 'update', module: { unit: 'argos' } });
    const activity = journal.snapshot.snapshot(facts).activity.filter((entry) => entry.requestId === 'req-b');
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ target: 'unit:argos', status: 'awaiting-landing' });
  });

  it('工作台更新：selfUpdateAt 出现在 journal，外部 ok 后落成功', async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const journal = createMarketJournal();
      const market = withMarketJournal(
        { updateWorkbench: async () => ({ change: { application: 'applied' } }) } as unknown as MarketService,
        journal.activity,
      );

      await dispatchMarket(market, {
        action: 'update-workbench',
        name: '@dsh-workbench/core',
        requestId: 'req-w',
        verb: 'update-workbench',
      });

      expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({
        requestId: 'req-w',
        target: 'workbench:self',
        selfUpdateAt: startedAt,
        status: 'awaiting-landing',
      });

      const ok = {
        ...facts,
        selfUpdate: { state: 'ok' as const, at: new Date(startedAt + 1).toISOString() },
      };
      const stop = createMarketLanding(journal, () => ok).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.snapshot.snapshot(ok).activity[0]).toMatchObject({
        status: 'succeeded',
        outcome: { kind: 'workbench', state: 'ok' },
      });
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('写失败：journal 记 failed + write-failed，不再弹成功 toast', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      {
        update: async () => {
          throw new Error('boom');
        },
      } as unknown as MarketService,
      journal.activity,
    );

    await expect(
      dispatchMarket(market, {
        action: 'update',
        unit: 'argos',
        requestId: 'req-2',
        verb: 'update-deps',
      }),
    ).rejects.toThrow('boom');

    expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({
      requestId: 'req-2',
      status: 'failed',
      failureCode: 'write-failed',
      failure: 'boom',
    });
  });

  it('★ 结构化失败：命令、退出码、原始输出都进 journal（卡片才看得见）', async () => {
    const journal = createMarketJournal();
    const output = 'ERR_SQLITE_ERROR unable to open database file';
    const market = withMarketJournal(
      {
        update: async () => {
          throw new WorkbenchDataError('install-failed', '命令失败（退出码 1）。', {
            detail: output,
            failure: { command: "pnpm add --dir /w/libs 'opencli-workflow@1.1.35'", exitCode: 1, output },
          });
        },
      } as unknown as MarketService,
      journal.activity,
    );

    await expect(
      dispatchMarket(market, {
        action: 'update',
        unit: 'argos',
        requestId: 'req-3',
        verb: 'update-deps',
      }),
    ).rejects.toThrow('命令失败');

    expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({
      requestId: 'req-3',
      status: 'failed',
      failureCommand: "pnpm add --dir /w/libs 'opencli-workflow@1.1.35'",
      failureExitCode: 1,
      failureOutput: output,
    });
  });
});
