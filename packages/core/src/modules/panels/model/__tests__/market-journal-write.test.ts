import { describe, expect, it } from 'vitest';
import type { MarketService } from '../market-routes/market';
import { createMarketJournal } from '@/shared/api/host/market/market-journal';
import { emptyMarketFacts } from '@/shared/api/host/__tests__/market-facts-fixture';
import { progressReportOf, withMarketJournal } from '../market-transaction/market-journal-write';
import type { ActionProgressReport } from '../market-transaction/market-types';
import { marketLandedOf } from '../market-transaction/market-landing';
import { marketWriteIntentOf } from '../market-write/intent';
import { MARKET_WRITE_BINDINGS } from '../market-write/actions';

const facts = emptyMarketFacts();

function fakeMarket(overrides: Record<string, unknown>): MarketService {
  return overrides as unknown as MarketService;
}

describe('市场写入口 journal 代理', () => {
  it('★ 表里每个写方法都由 journal 代理接上（加动作忘了绑定就会红）', () => {
    const market = withMarketJournal(fakeMarket({}), createMarketJournal().write);
    for (const binding of Object.values(MARKET_WRITE_BINDINGS)) {
      expect(typeof market[binding.method], binding.method).toBe('function');
    }
  });

  it('journal 直接消费写入口给的 intent：target 与 verb 不再从方法名猜', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ install: async () => ({ unit: 'b' }) }), journal.write);
    await market.install('a', {
      intent: marketWriteIntentOf({ action: 'install', unit: 'b', verb: 'reinstall' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'unit:b',
      kind: 'installing',
      landing: 'roster',
      verb: 'reinstall',
    });
  });

  it('无 requestId 的直调也写 intent 的 verb 与 target（新行为锁）', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ dismissFollowUp: async () => undefined }),
      journal.write,
    );
    await market.dismissFollowUp('follow-1', {
      intent: marketWriteIntentOf({ action: 'dismiss-followup', id: 'follow-1' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'followup:follow-1',
      verb: 'dismiss-followup',
      kind: 'dismissing',
    });
  });

  it('安装写成功先记 awaiting-landing，不冒充 installed', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ install: async () => ({ unit: 'a' }) }), journal.write);
    await market.install('a', { intent: marketWriteIntentOf({ action: 'install', unit: 'a' }) });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'unit:a',
      kind: 'installing',
      status: 'awaiting-landing',
    });
  });

  it('卸载写成功只进 awaiting-landing，等落地读确认', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ uninstall: async () => ({ entry: { unit: 'a' } }) }), journal.write);
    await market.uninstall('a', { intent: marketWriteIntentOf({ action: 'uninstall', unit: 'a' }) });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ kind: 'removing', status: 'awaiting-landing' });
  });

  it('按 spec 安装成功后把 spec target 换成真实 unit，落地读才找得到', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ installBundle: async () => ({ module: { unit: 'a' }, change: {} }) }),
      journal.write,
    );
    await market.installBundle('@a/b', {
      intent: marketWriteIntentOf({ action: 'install-bundle', spec: '@a/b' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ target: 'unit:a', status: 'awaiting-landing' });
  });

  it('★ 插件包按 spec 装成功后，target 与 landing 一起换成 plugin', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({
        installBundle: async () => ({
          module: { kind: 'not-module', pkg: '@a/p' },
          plugin: { kind: 'runtime-plugin', pkg: '@a/p' },
          change: { application: 'applied' },
        }),
      }),
      journal.write,
    );
    await market.installBundle('@a/p', {
      intent: marketWriteIntentOf({ action: 'install-bundle', spec: '@a/p' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'plugin:@a/p',
      landing: 'plugin',
      status: 'awaiting-landing',
    });
  });

  it('★ 非模块包安装回执即终态，不挂在 spec 上等落地', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({
        installBundle: async () => ({
          module: { kind: 'not-module', pkg: 'plain-pkg' },
          change: { application: 'applied' },
        }),
      }),
      journal.write,
    );
    await market.installBundle('plain-pkg', {
      intent: marketWriteIntentOf({ action: 'install-bundle', spec: 'plain-pkg' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ target: 'spec:plain-pkg', status: 'succeeded' });
  });

  it('★ 插件包卸载没有 unit 时，target 换成 plugin，removal 才判得掉', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ removeBundle: async () => ({ change: { application: 'applied' }, keptFor: [] }) }),
      journal.write,
    );
    await market.removeBundle('@a/p', {
      intent: marketWriteIntentOf({ action: 'remove-bundle', name: '@a/p' }),
    });
    const snapshot = journal.query.snapshot(facts);
    expect(snapshot.activity[0]).toMatchObject({
      target: 'plugin:@a/p',
      kind: 'removing',
      landing: 'removal',
    });
    expect(marketLandedOf(snapshot.activity[0] as never, facts)).toBe(true);
  });

  it('★ 工作台自更新回 restart-required 时进 awaiting-landing，并带上 selfUpdateAt', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({
        updateWorkbench: async () => ({
          change: { application: 'restart-required', stage: 'install', changed: false, target: 'x' },
          module: { kind: 'unknown', pkg: 'x' },
          supply: { state: 'no-needs' },
        }),
      }),
      journal.write,
    );
    await market.updateWorkbench('', {
      intent: marketWriteIntentOf({
        action: 'update-workbench',
        requestId: 'w',
      }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'workbench:self',
      status: 'awaiting-landing',
      landing: 'workbench',
    });
    expect(journal.query.snapshot(facts).activity[0]?.selfUpdateAt).toEqual(expect.any(Number));
    expect(journal.query.snapshot(facts).restartRequired).toEqual([]);
  });

  it('失败记 failed 并继续抛错', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ update: async () => { throw new Error('boom'); } }), journal.write);
    await expect(
      market.update('a', { intent: marketWriteIntentOf({ action: 'update', unit: 'a' }) }),
    ).rejects.toThrow('boom');
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      status: 'failed',
      failure: 'boom',
      failureCode: 'write-failed',
    });
  });

  it('★★ 更新依赖的 target 是 shared:<need id>，不再重复拼 lib', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ updateDependency: async () => ({ change: { application: 'applied' } }) }), journal.write);
    await market.updateDependency('lib:opencli-workflow', {
      intent: marketWriteIntentOf({ action: 'update-dependency', id: 'lib:opencli-workflow' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'shared:lib:opencli-workflow',
      kind: 'updating-deps',
    });
  });

  it('★★ 卸载按 spec 写，但结果回传 unit 后 rekey 到 unit：pending 才落得下来', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ removeBundle: async () => ({ change: { application: 'applied' }, keptFor: [], unit: 'a' }) }),
      journal.write,
    );
    await market.removeBundle('@acme/a', {
      intent: marketWriteIntentOf({ action: 'remove-bundle', name: '@acme/a' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ target: 'unit:a', kind: 'removing' });
  });

  it('★★ 返回式失败记 failed（跨刷新还在），不冒充成功', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ update: async () => ({ change: { application: 'failed', errorDetail: 'pnpm 退出码 1' } }) }),
      journal.write,
    );
    await market.update('a', { intent: marketWriteIntentOf({ action: 'update', unit: 'a' }) });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      status: 'failed',
      failure: 'pnpm 退出码 1',
      failureCode: 'write-failed',
    });
  });

  it('★★ 返回式取消记 cancelled', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ installBundle: async () => ({ change: { application: 'cancelled' } }) }),
      journal.write,
    );
    await market.installBundle('@acme/a', {
      intent: marketWriteIntentOf({ action: 'install-bundle', spec: '@acme/a' }),
    });
    expect(journal.query.snapshot(facts).activity[0]?.status).toBe('cancelled');
  });

  it('★★ spec 安装 rekey 后，待重启也记在 unit 上（行与徽标才看得到）', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ installBundle: async () => ({ change: { application: 'restart-required' }, module: { unit: 'a' } }) }),
      journal.write,
    );
    await market.installBundle('@acme/a@2', {
      intent: marketWriteIntentOf({ action: 'install-bundle', spec: '@acme/a@2' }),
    });
    const snapshot = journal.query.snapshot(facts);
    expect(snapshot.activity[0]?.target).toBe('unit:a');
    expect(snapshot.restartRequired[0]).toMatchObject({ target: 'unit:a', kind: 'module' });
  });

  it('使用写入口传入的 requestId / target / verb，不再自造 requestId', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ install: async () => ({ unit: 'a' }) }), journal.write);
    await market.install('a', {
      intent: marketWriteIntentOf({ action: 'install', unit: 'a', requestId: 'req-1', label: '装 A' }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      requestId: 'req-1',
      target: 'unit:a',
      verb: 'install',
      status: 'awaiting-landing',
    });
  });

  it('★★ 装依赖写 installing-deps：行内进度才说「正在安装依赖」', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ install: async () => ({ unit: 'a' }) }), journal.write);
    await market.install('a', {
      intent: marketWriteIntentOf({
        action: 'install',
        unit: 'a',
        requestId: 'req-deps',
        verb: 'install-deps',
      }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      target: 'unit:a',
      kind: 'installing-deps',
      verb: 'install-deps',
      status: 'awaiting-landing',
    });
  });

  it('spec 安装的 meta target 保持 spec，成功后仍 rekey 到 unit', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ installBundle: async () => ({ module: { unit: 'a' }, change: {} }) }),
      journal.write,
    );
    await market.installBundle('@a/b', {
      intent: marketWriteIntentOf({
        action: 'install-bundle',
        spec: '@a/b',
        requestId: 'req-spec',
      }),
    });
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({
      requestId: 'req-spec',
      target: 'unit:a',
    });
  });

  it('build 批准只随请求，不写进 journal', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(fakeMarket({ install: async () => ({ unit: 'a' }) }), journal.write);
    await market.install('a', {
      approvedBuilds: ['esbuild'],
      intent: marketWriteIntentOf({ action: 'install', unit: 'a', requestId: 'req-build' }),
    });
    expect(journal.store.serialize()).not.toContain('esbuild');
    expect(journal.store.serialize()).not.toContain('approvedBuilds');
  });

  it('restart-required 写记录并落 succeeded', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({ updateBundle: async () => ({ change: { application: 'restart-required' } }) }),
      journal.write,
    );
    await market.updateBundle('a', {
      intent: marketWriteIntentOf({ action: 'update-bundle', unit: 'a' }),
    });
    const snapshot = journal.query.snapshot(facts);
    expect(snapshot.activity[0]?.status).toBe('succeeded');
    expect(snapshot.restartRequired[0]).toMatchObject({ target: 'unit:a', kind: 'module' });
  });
});

describe('市场动作的真实进度', () => {
  it('★ 包给动作的 report 会写进 journal 条目：kind=steps、done/total/stage、带 at', async () => {
    const journal = createMarketJournal();
    let live: unknown;
    const market = withMarketJournal(
      fakeMarket({
        install: async (_unit: string, options?: { readonly report?: ActionProgressReport }) => {
          options?.report?.({ done: 0, total: 4, stage: 'prepare' });
          live = journal.query.snapshot(facts).activity[0]?.progress;
          options?.report?.({ done: 2, total: 4, stage: 'execute' });
          return { unit: 'a' };
        },
      }),
      journal.write,
    );

    await market.install('a', {
      intent: marketWriteIntentOf({ action: 'install', unit: 'a', requestId: 'req-progress' }),
    });

    expect(live).toMatchObject({ kind: 'steps', done: 0, total: 4, stage: 'prepare' });
    const progress = journal.query.snapshot(facts).activity[0]?.progress;
    expect(progress).toMatchObject({ kind: 'steps', done: 2, total: 4, stage: 'execute' });
    expect(progress?.at).toEqual(expect.any(Number));
  });

  it('★ 进度类别由 stage / action 算出，写入后读回也带 category', async () => {
    const journal = createMarketJournal();
    let derived: unknown;
    let explicit: unknown;
    let plain: unknown;
    let saved = '';
    const market = withMarketJournal(
      fakeMarket({
        install: async (_unit: string, options?: { readonly report?: ActionProgressReport }) => {
          options?.report?.({ done: 0, total: 2, stage: 'execute', action: 'install-deps' });
          derived = journal.query.snapshot(facts).activity[0]?.progress;
          saved = journal.store.serialize();
          options?.report?.({ done: 1, total: 2, stage: 'execute', category: 'wire' });
          explicit = journal.query.snapshot(facts).activity[0]?.progress;
          options?.report?.({ done: 2, total: 2, stage: 'execute' });
          plain = journal.query.snapshot(facts).activity[0]?.progress;
          return { unit: 'a' };
        },
      }),
      journal.write,
    );

    await market.install('a', {
      intent: marketWriteIntentOf({ action: 'install', unit: 'a', requestId: 'req-progress-category' }),
    });

    expect(derived).toMatchObject({ category: 'install' });
    expect(explicit).toMatchObject({ category: 'wire' });
    expect(plain).toMatchObject({ category: 'prepare' });
    const restored = createMarketJournal();
    restored.store.restore(saved);
    expect(restored.query.snapshot(facts).activity[0]?.progress).toMatchObject({ category: 'install' });
  });

  it('★ 当前动作带进 journal，不改写回退', async () => {
    const journal = createMarketJournal();
    let live: unknown;
    const market = withMarketJournal(
      fakeMarket({
        install: async (_unit: string, options?: { readonly report?: ActionProgressReport }) => {
          options?.report?.({ done: 6, total: 7, stage: 'execute', action: 'install-deps' });
          options?.report?.({ done: 0, total: 7, stage: 'execute', action: 'remove-deps' });
          live = journal.query.snapshot(facts).activity[0]?.progress;
          return { unit: 'a' };
        },
      }),
      journal.write,
    );

    await market.install('a', {
      intent: marketWriteIntentOf({ action: 'install', unit: 'a', requestId: 'req-retry' }),
    });

    expect(live).toMatchObject({
      kind: 'steps',
      done: 0,
      total: 7,
      stage: 'execute',
      action: 'remove-deps',
    });
  });

  it('★ 动作到终态后进度消失：快照与落盘都不再带 progress', async () => {
    const journal = createMarketJournal();
    const market = withMarketJournal(
      fakeMarket({
        installBundle: async (_spec: string, options?: { readonly report?: ActionProgressReport }) => {
          options?.report?.({ done: 0, total: 2, stage: 'download' });
          options?.report?.({ done: 1, total: 2, stage: 'register' });
          return { module: { kind: 'not-module', pkg: 'plain-pkg' }, change: { application: 'applied' } };
        },
      }),
      journal.write,
    );

    await market.installBundle('plain-pkg', {
      intent: marketWriteIntentOf({
        action: 'install-bundle',
        spec: 'plain-pkg',
        requestId: 'req-terminal',
      }),
    });

    const snapshot = journal.query.snapshot(facts);
    expect(snapshot.activity[0]?.status).toBe('succeeded');
    expect(snapshot.activity[0]?.progress).toBeUndefined();
    expect(journal.store.serialize()).not.toContain('"progress"');
  });
});

describe('进度投影 progressReportOf', () => {
  it('★ 一份 ProgressStep 样本投成 kind=steps 的进度报告：派生 category、补 source / site / at，retry* 原样带上', () => {
    expect(
      progressReportOf(
        {
          done: 2,
          total: 5,
          stage: 'execute',
          action: 'install-deps',
          planId: 'plan-a',
          retryReason: 'store-mismatch',
          retryDetail: 'leftover',
          retryCommand: 'pnpm add x',
        },
        'install',
        'stack',
        42,
      ),
    ).toEqual({
      kind: 'steps',
      done: 2,
      total: 5,
      stage: 'execute',
      category: 'install',
      action: 'install-deps',
      planId: 'plan-a',
      source: 'install',
      site: 'stack',
      retryReason: 'store-mismatch',
      retryDetail: 'leftover',
      retryCommand: 'pnpm add x',
      at: 42,
    });
  });
});
