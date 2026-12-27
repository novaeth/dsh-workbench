import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  emptyMarketFacts,
  MarketJournal,
  restartKindOf,
  WORKBENCH_FAST_WINDOW_MS,
  WORKING_MAX_AGE_MS,
} from '@/shared/api/host/market/market-journal';

const facts = emptyMarketFacts();

describe('宿主市场 journal', () => {
  it('待重启按 target 归类', () => {
    expect(restartKindOf('plugin:@p/hello')).toBe('plugin');
    expect(restartKindOf('shared:lib:git')).toBe('shared');
    expect(restartKindOf('unit:a')).toBe('module');
  });

  it('★★ 落地读超时只是重试，不把 activity 判失败', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 0 });
    journal.landing('r1', undefined, undefined, undefined, 0);
    const reads = journal.beginLandingReads(1000);
    expect(reads).toHaveLength(1);
    journal.retryLandingReads(reads, 2000);
    const snapshot = journal.snapshot(facts, 2000);
    expect(snapshot.activity[0]?.status).toBe('awaiting-landing');
    expect(snapshot.reads[0]).toMatchObject({ status: 'completed', outcome: 'unchecked' });
  });

  it('★★ working 也会超时：写通道卡死不会永远转下去', () => {
    const journal = new MarketJournal();
    const at = 1_000_000;
    journal.begin({
      requestId: 'r-work',
      target: 'unit:a',
      kind: 'updating',
      landing: 'version',
      status: 'working',
      startedAt: at - WORKING_MAX_AGE_MS - 1,
    });
    journal.exhaust(at);
    expect(journal.snapshot(facts, at).activity[0]).toMatchObject({
      status: 'interrupted',
      reason: 'timeout',
    });
  });

  it('记录开始、等待落地、成功', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    journal.landing('r1');
    journal.landed('r1');
    const snapshot = journal.snapshot(facts, 20);
    expect(snapshot.activity[0]?.status).toBe('succeeded');
    expect(snapshot.activity[0]?.result).toBe('installed');
    expect(snapshot.revision).toBe(3);
  });

  it('宿主重启把进行中的写和读标成 interrupted，并 bump epoch', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.readStart({ readId: 'read1', purpose: 'landing', scope: { mode: 'targets', targets: ['unit:a'] }, startedAt: 11 });
    journal.interrupt();
    const snapshot = journal.snapshot(facts, 20);
    expect(snapshot.activity[0]?.status).toBe('interrupted');
    expect(snapshot.reads[0]?.status).toBe('interrupted');
    expect(snapshot.epoch).toBe('e1');
  });

  it('重启后的 confirming 也会排期，不靠下一个 awaiting-landing', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.landing('r1');
    journal.interrupt();
    expect(journal.landingWaitMs(20)).toBe(800);
  });

  it('确认成功会清掉 restart 标记', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.landing('r1');
    journal.interrupt();
    journal.landed('r1');
    expect(journal.snapshot(facts, 20).restartRequired).toEqual([]);
  });

  it('重启时为等落地的写补一条 reason=interrupted 的 restart-required', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10, version: '2.0.0' });
    journal.landing('r1');
    journal.interrupt();
    const snapshot = journal.snapshot(facts, 20);
    expect(snapshot.restartRequired[0]).toMatchObject({
      target: 'unit:a',
      state: 'confirming',
      reason: 'interrupted',
      version: '2.0.0',
    });
    expect(snapshot.activity[0]?.status).toBe('interrupted');
  });

  it('读完成带 concludedAt，失败带 reason', () => {
    const journal = new MarketJournal();
    journal.readStart({ readId: 'read1', purpose: 'verification', scope: { mode: 'all' }, startedAt: 10 });
    journal.readComplete('read1', 'confirmed', 20);
    journal.readStart({ readId: 'read2', purpose: 'global', scope: { mode: 'all' }, startedAt: 30 });
    journal.readFailed('read2', 'timeout');
    const snapshot = journal.snapshot(facts, 40);
    expect(snapshot.reads[0]).toMatchObject({ status: 'completed', outcome: 'confirmed', concludedAt: 20 });
    expect(snapshot.reads[1]).toMatchObject({ status: 'failed', reason: 'timeout' });
  });

  it('卸载落地看“不在”，不是看“在”', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'removing', landing: 'removal', startedAt: 10 });
    journal.landing('r1', undefined, undefined, undefined, 10);
    const reads = journal.beginLandingReads(810);
    journal.completeLandingReads(reads, () => true, 810);
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded', result: 'removed' });
  });

  it('落地读按退避排，失败只标 not-landed 不落结论', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1', undefined, undefined, undefined, 0);
    expect(journal.beginLandingReads(0)).toHaveLength(0);
    const first = journal.beginLandingReads(800);
    expect(first).toHaveLength(1);
    journal.completeLandingReads(first, () => false, 800);
    expect(journal.beginLandingReads(1000)).toHaveLength(0);
    expect(journal.beginLandingReads(2800)).toHaveLength(1);
  });

  it('确认耗尽标 unconfirmed，不是 failed', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1', undefined, undefined, undefined, 0);
    const reads = journal.beginLandingReads(800);
    journal.completeLandingReads(reads, () => false, 800);
    journal.exhaust(600_000);
    const snapshot = journal.snapshot(facts, 600_000);
    expect(snapshot.activity[0]).toMatchObject({
      status: 'unconfirmed',
      reason: 'unknown',
      failureCode: 'confirmation-failed',
    });
  });

  it('数据读不到时标 unconfirmed，同样写下 confirmation-failed', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1');
    journal.unconfirm('unit:a');
    const snapshot = journal.snapshot(facts, 1000);
    expect(snapshot.activity[0]).toMatchObject({
      status: 'unconfirmed',
      failureCode: 'confirmation-failed',
    });
  });

  it('保留最近终态，清掉过期记录', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'old', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 0 });
    journal.landed('old');
    journal.begin({ requestId: 'new', target: 'unit:b', kind: 'installing', landing: 'roster', startedAt: 8 * 24 * 60 * 60 * 1000 });
    journal.landed('new');
    journal.prune(9 * 24 * 60 * 60 * 1000);
    expect(journal.snapshot(facts).activity.map((entry) => entry.requestId)).toEqual(['new']);
  });

  it('restart-required 去重，清除后消失', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    journal.restartRequired({ target: 'unit:a', kind: 'module', requestId: 'r1', reason: 'applied' });
    journal.restartRequired({ target: 'unit:a', kind: 'module', requestId: 'r1', reason: 'applied' });
    expect(journal.snapshot(facts).restartRequired[0]).toMatchObject({ state: 'pending' });
    journal.clearRestart('unit:a');
    expect(journal.snapshot(facts).restartRequired).toHaveLength(0);
  });

  it('序列化后可以恢复并 bump revision', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    const text = journal.serialize();
    const next = new MarketJournal();
    next.restore(text);
    const snapshot = next.snapshot(facts, 20);
    expect(snapshot.activity[0]?.requestId).toBe('r1');
    expect(snapshot.revision).toBe(2);
  });

  it('begin 幂等：同一 requestId 不新建活动', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    journal.begin({ requestId: 'r1', target: 'unit:b', kind: 'updating', landing: 'version', startedAt: 20 });
    const snapshot = journal.snapshot(facts, 30);
    expect(snapshot.activity).toHaveLength(1);
    expect(snapshot.activity[0]?.target).toBe('unit:a');
  });

  it('★ 确认时版本对不上就不清待重启（降级残留的旧版本不算已生效）', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.landing('r1');
    journal.restartRequired({
      target: 'unit:a',
      kind: 'module',
      requestId: 'r1',
      reason: 'applied',
      version: '2.0.0',
    });

    journal.confirmTarget('unit:a', true, '1.0.0');
    expect(journal.snapshot(facts, 20).restartRequired[0]).toMatchObject({ state: 'pending' });
    expect(journal.snapshot(facts, 20).activity[0]).toMatchObject({ status: 'awaiting-landing' });

    journal.confirmTarget('unit:a', true, '2.0.0');
    const snapshot = journal.snapshot(facts, 30);
    expect(snapshot.restartRequired).toEqual([]);
    expect(snapshot.activity[0]).toMatchObject({ status: 'succeeded' });
  });

  it('★ 目标已不在时不清待重启，也不说确认成功', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.landing('r1');
    journal.landed('r1');
    journal.restartRequired({ target: 'unit:a', kind: 'module', requestId: 'r1', reason: 'applied' });

    const confirmed = journal.confirmTarget('unit:a', false);

    expect(confirmed).toBe(false);
    expect(journal.snapshot(facts, 20).restartRequired).toHaveLength(1);
  });

  it('★ 新写落地成功就清掉同 target 的待重启（不再与成功 toast 并存）', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 0 });
    journal.landing('r1');
    journal.restartRequired({
      target: 'unit:a',
      kind: 'module',
      requestId: 'r1',
      reason: 'applied',
      version: '2.0.0',
    });
    expect(journal.snapshot(facts, 10).restartRequired).toHaveLength(1);

    journal.begin({ requestId: 'r2', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 20 });
    journal.landing('r2', undefined, undefined, undefined, 20);
    journal.completeLandingReads(journal.beginLandingReads(820), () => true, 900);

    const snapshot = journal.snapshot(facts, 950);
    expect(snapshot.activity.find((one) => one.requestId === 'r2')).toMatchObject({ status: 'succeeded' });
    expect(snapshot.restartRequired).toEqual([]);
  });

  it('★ 卸载被中断、重启后目标还在 → 确认失败，不是「已卸载」', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'removing', landing: 'removal', startedAt: 10 });
    journal.landing('r1');
    journal.interrupt();

    expect(journal.confirmTarget('unit:a', true, '1.0.0')).toBe(true);
    expect(journal.snapshot(facts, 20).activity[0]).toMatchObject({
      status: 'failed',
      failureCode: 'confirmation-failed',
    });
  });

  it('★ 只剩 restart-required 记录时，20 次确认失败也要把它收回 pending（不再永久 800ms）', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1');
    journal.landed('r1');
    journal.restartRequired({ target: 'unit:a', kind: 'module', requestId: 'r1', reason: 'applied' });
    journal.interrupt();
    expect(journal.snapshot(facts, 10).restartRequired[0]).toMatchObject({ state: 'confirming' });

    expect(journal.confirmTarget('unit:a', false)).toBe(false);
    for (let i = 0; i < 20; i += 1) journal.unconfirm('unit:a');

    expect(journal.snapshot(facts, 40).restartRequired[0]).toMatchObject({ state: 'pending' });
    expect(journal.landingWaitMs(40, true)).not.toBe(800);
  });

  it('★ 已到终态的活动不会被迟到的 landing 打回 awaiting', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'shared:lib:a', kind: 'updating-deps', landing: 'shared', startedAt: 0 });
    journal.landing('r1', undefined, undefined, undefined, 0);
    journal.completeLandingReads(journal.beginLandingReads(800), () => true, 900);
    expect(journal.snapshot(facts, 1000).activity[0]).toMatchObject({ status: 'succeeded' });

    journal.landing('r1');
    expect(journal.snapshot(facts, 1100).activity[0]).toMatchObject({ status: 'succeeded' });
  });

  it('setOutcome terminal 按 outcome 派生 result，并清 restart', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'plugin:@p/x', kind: 'removing', landing: 'none', startedAt: 10 });
    journal.restartRequired({ target: 'plugin:@p/x', kind: 'plugin', requestId: 'r1', reason: 'applied' });
    journal.setOutcome('r1', {
      outcome: { kind: 'plugin', pkg: '@p/x', state: 'kept' },
      terminal: true,
    });
    const snapshot = journal.snapshot(facts, 20);
    expect(snapshot.activity[0]).toMatchObject({ status: 'succeeded', result: 'removed' });
    expect(snapshot.restartRequired).toEqual([]);
  });

  it('setOutcome 非 terminal 只写 outcome，不改状态', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.setOutcome('r1', { outcome: { kind: 'dependency', id: 'unit:a', state: 'updated' } });
    const snapshot = journal.snapshot(facts, 20);
    expect(snapshot.activity[0]?.status).toBe('working');
    expect(snapshot.activity[0]?.outcome).toMatchObject({ kind: 'dependency', state: 'updated' });
  });

  it('failActivity 写 failureCode / restored / detail', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 10 });
    journal.failActivity('r1', { code: 'restored', restored: '1.0.0', detail: 'rollback' });
    expect(journal.snapshot(facts, 20).activity[0]).toMatchObject({
      status: 'failed',
      failureCode: 'restored',
      restored: '1.0.0',
      failure: 'rollback',
    });
  });

  it('★ failActivity 带上命令、退出码与原始输出（长输出截断，不撑爆 journal）', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'shared:lib:x', kind: 'updating-deps', landing: 'shared', startedAt: 10 });
    journal.failActivity('r1', {
      code: 'write-failed',
      detail: '命令失败（退出码 1）',
      command: 'pnpm add --dir /w/libs x@1.1.35',
      exitCode: 1,
      output: 'x'.repeat(6000),
    });

    const entry = journal.snapshot(facts, 20).activity[0];
    expect(entry).toMatchObject({
      failureCommand: 'pnpm add --dir /w/libs x@1.1.35',
      failureExitCode: 1,
      failure: '命令失败（退出码 1）',
    });
    expect(entry?.failureOutput?.length).toBeLessThan(6000);
    expect(entry?.failureOutput).toContain('…');
  });

  it('landing 记录 selfUpdateAt', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt: 10 });
    journal.landing('r1', undefined, undefined, 1234);
    expect(journal.snapshot(facts, 20).activity[0]).toMatchObject({ status: 'awaiting-landing', selfUpdateAt: 1234 });
  });

  it('landed 对 dependency 派生 installed', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating-deps', landing: 'capability', startedAt: 10 });
    journal.landing('r1');
    journal.setOutcome('r1', { outcome: { kind: 'dependency', id: 'unit:a', state: 'updated' } });
    journal.landed('r1');
    expect(journal.snapshot(facts, 20).activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
  });

  it('工作台 interrupt 不置 interrupted，working 转 awaiting', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt: 10 });
    journal.interrupt();
    const snapshot = journal.snapshot(facts, 20);
    expect(snapshot.activity[0]).toMatchObject({ status: 'awaiting-landing' });
    expect(snapshot.restartRequired).toEqual([]);
  });

  it('restore 把旧 interrupted 工作台转 awaiting', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt: 10 });
    journal.interrupt();
    const text = journal.serialize();
    const next = new MarketJournal();
    next.restore(text);
    expect(next.snapshot(facts, 20).activity[0]).toMatchObject({ status: 'awaiting-landing' });
  });

  it('旧 journal 回填 verb/outcome/failureCode，工作台 interrupted 转 awaiting', () => {
    const base = Date.now() - 1000;
    const journal = new MarketJournal();
    journal.restore(
      JSON.stringify({
        revision: 1,
        epoch: 'e1',
        activity: [
          {
            requestId: 'old-install',
            target: 'unit:a',
            kind: 'installing',
            status: 'succeeded',
            landing: 'roster',
            startedAt: base,
            result: 'installed',
          },
          {
            requestId: 'old-remove',
            target: 'plugin:@p/x',
            kind: 'removing',
            status: 'succeeded',
            landing: 'plugin',
            startedAt: base + 10,
            result: 'removed',
          },
          {
            requestId: 'old-fail',
            target: 'unit:b',
            kind: 'updating',
            status: 'failed',
            landing: 'version',
            startedAt: base + 20,
            failure: 'boom',
          },
          {
            requestId: 'old-workbench',
            target: 'workbench:self',
            kind: 'updating',
            status: 'interrupted',
            landing: 'workbench',
            startedAt: base + 30,
          },
        ],
        reads: [],
        restartRequired: [],
      }),
    );
    const activity = journal.snapshot(facts, base + 100).activity;
    expect(activity[0]).toMatchObject({ verb: 'install', outcome: { kind: 'module', unit: 'a', state: 'installed' } });
    expect(activity[1]).toMatchObject({ verb: 'remove', outcome: { kind: 'plugin', pkg: '@p/x', state: 'removed' } });
    expect(activity[2]).toMatchObject({ verb: 'update', failureCode: 'write-failed' });
    expect(activity[3]).toMatchObject({ status: 'awaiting-landing' });
    expect(activity[3]?.outcome).toBeUndefined();
  });

  it('工作台不被 10 分钟耗尽：先 1.5s 快查，超过 10 分钟后放慢到 60s', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt: 0 });
    journal.landing('w1');
    expect(journal.landingWaitMs(0)).toBe(1_500);
    expect(journal.landingWaitMs(WORKBENCH_FAST_WINDOW_MS + 1)).toBe(60_000);
    journal.exhaust(600_000);
    const snapshot = journal.snapshot(facts, 600_000);
    expect(snapshot.activity[0]?.status).toBe('awaiting-landing');
    expect(journal.beginLandingReads(60_000)).toHaveLength(1);
  });
});

describe('动作预算与落地修正（B2/B3）', () => {
  const at = 1_000_000;

  it('★ 10 分钟动作预算耗尽只是「还不知道」：未装时确认不直接落 failed', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: at - WORKING_MAX_AGE_MS - 1 });
    journal.exhaust(at);
    expect(journal.snapshot(facts, at).activity[0]).toMatchObject({ status: 'interrupted', failure: 'no-response' });

    expect(journal.confirmTarget('unit:a', false)).toBe(false);
    expect(journal.snapshot(facts, at).activity[0]).toMatchObject({ status: 'interrupted' });
  });

  it('★ 预算耗尽后真实落地能修正：写通道回来就进 awaiting-landing，落地读确认成功', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: at - WORKING_MAX_AGE_MS - 1 });
    journal.exhaust(at);
    journal.landing('r1', '2.0.0', undefined, undefined, at);
    expect(journal.snapshot(facts, at).activity[0]).toMatchObject({ status: 'awaiting-landing', version: '2.0.0' });

    const reads = journal.beginLandingReads(at + 800);
    expect(reads).toHaveLength(1);
    journal.completeLandingReads(reads, () => true, at + 900);
    expect(journal.snapshot(facts, at + 900).activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
  });

  it('★ 预算耗尽后 installed=true 也不算假成功：写通道没回来前确认不落终态', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: at - WORKING_MAX_AGE_MS - 1 });
    journal.exhaust(at);

    expect(journal.confirmTarget('unit:a', true, '2.0.0')).toBe(false);
    expect(journal.snapshot(facts, at).activity[0]).toMatchObject({ status: 'interrupted' });
  });

  it('★ 期望版本没到就不算落地：installed=true 但版号还是旧的 → 假成功被挡住', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1', '2.0.0', '1.0.0', undefined, 0);

    expect(journal.confirmTarget('unit:a', true, '1.0.0')).toBe(false);
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ status: 'awaiting-landing' });

    expect(journal.confirmTarget('unit:a', true, '2.0.0')).toBe(true);
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded' });
  });

  it('无期望版本字段时保持现行为：装上了就算落地', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 0 });
    journal.landing('r1', undefined, undefined, undefined, 0);

    expect(journal.confirmTarget('unit:a', true, '1.0.0')).toBe(true);
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
  });

  it('★ 预算耗尽的 confirmation-failed 结论能被真实落地修正', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1', '2.0.0', undefined, undefined, 0);
    journal.completeLandingReads(journal.beginLandingReads(800), () => false, 800);
    journal.exhaust(600_000);
    expect(journal.snapshot(facts, 600_000).activity[0]).toMatchObject({
      status: 'unconfirmed',
      failure: 'confirmation-exhausted',
      failureCode: 'confirmation-failed',
    });

    journal.landing('r1', '2.0.0', undefined, undefined, 610_000);
    const revived = journal.snapshot(facts, 610_000).activity[0];
    expect(revived).toMatchObject({ status: 'awaiting-landing', version: '2.0.0' });
    expect(revived?.failure).toBeUndefined();
    expect(revived?.failureCode).toBeUndefined();
  });

  it('★★ 落地预算从进 awaiting-landing 算：动作开始得再早也等得到第一次落地读', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: at - WORKING_MAX_AGE_MS - 1 });
    journal.landing('r1', '2.0.0', undefined, undefined, at);

    const wait = journal.landingWaitMs(at);
    expect(wait).toBeGreaterThan(0);
    expect(journal.beginLandingReads(at + wait)).toHaveLength(1);
  });

  it('★★ 落地读重试不因动作开始得早而提前耗尽（至少一次落地读）', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: at - WORKING_MAX_AGE_MS - 1 });
    journal.landing('r1', '2.0.0', undefined, undefined, at);
    const first = journal.beginLandingReads(at + 800);
    expect(first).toHaveLength(1);
    journal.completeLandingReads(first, () => false, at + 800);

    const second = journal.beginLandingReads(at + 2800);
    expect(second).toHaveLength(1);
    journal.completeLandingReads(second, () => false, at + 2800);
    journal.exhaust(at + 2800);
    expect(journal.snapshot(facts, at + 2800).activity[0]).toMatchObject({ status: 'awaiting-landing' });
  });
});

describe('journal 持久化与旧记录回填', () => {
  const legacy = (over: Partial<ActivityEntry>): ActivityEntry =>
    ({
      requestId: 'r1',
      target: 'unit:a',
      kind: 'installing',
      status: 'succeeded',
      landing: 'roster',
      startedAt: Date.now(),
      ...over,
    }) as ActivityEntry;

  it('restore 后 snapshot 带 revision/epoch，serialize 可再读', () => {
    const journal = new MarketJournal();
    journal.restore(JSON.stringify({ revision: 3, epoch: 'e3', activity: [], reads: [], restartRequired: [] }));
    const snapshot = journal.snapshot(facts, 100);
    expect(snapshot).toMatchObject({ revision: 4, epoch: 'e3', serverNow: 100, activity: [] });
    expect(JSON.parse(journal.serialize())).toMatchObject({ revision: 4, epoch: 'e3' });
  });

  it('按 kind/target/result 回填 verb 与 outcome', () => {
    const journal = new MarketJournal();
    journal.restore(
      JSON.stringify({
        revision: 0,
        epoch: 'e0',
        activity: [
          legacy({ requestId: 'r1', result: 'installed' }),
          legacy({ requestId: 'r2', target: 'plugin:@p/x', kind: 'removing', result: 'removed' }),
        ],
        reads: [],
        restartRequired: [],
      }),
    );
    const activity = journal.snapshot(facts, 100).activity;
    expect(activity.find((one) => one.requestId === 'r1')).toMatchObject({
      verb: 'install',
      outcome: { kind: 'module', unit: 'a', state: 'installed' },
    });
    expect(activity.find((one) => one.requestId === 'r2')).toMatchObject({
      verb: 'remove',
      outcome: { kind: 'plugin', pkg: '@p/x', state: 'removed' },
    });
  });

  it('failed 旧条目补 write-failed，未知目标不伪造 outcome', () => {
    const journal = new MarketJournal();
    journal.restore(
      JSON.stringify({
        revision: 0,
        epoch: 'e0',
        activity: [legacy({ status: 'failed', failure: 'boom', target: 'what:ever' })],
        reads: [],
        restartRequired: [],
      }),
    );
    const entry = journal.snapshot(facts, 100).activity[0];
    expect(entry?.failureCode).toBe('write-failed');
    expect(entry?.outcome).toBeUndefined();
  });

  it('outcome 派生 result', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster' });
    journal.setOutcome('r1', {
      outcome: { kind: 'module', unit: 'a', state: 'removed' },
      terminal: true,
    });
    expect(journal.snapshot(facts, 100).activity[0]?.result).toBe('removed');

    const kept = new MarketJournal();
    kept.begin({ requestId: 'r2', target: 'plugin:p', kind: 'updating', landing: 'plugin' });
    kept.setOutcome('r2', {
      outcome: { kind: 'plugin', pkg: 'p', state: 'kept' },
      terminal: true,
    });
    expect(kept.snapshot(facts, 100).activity[0]?.result).toBe('removed');

    const dismissed = new MarketJournal();
    dismissed.begin({ requestId: 'r3', target: 'unit:a', kind: 'dismissing', landing: 'none' });
    dismissed.setOutcome('r3', { outcome: { kind: 'dismiss' }, terminal: true });
    expect(dismissed.snapshot(facts, 100).activity[0]?.result).toBeUndefined();
  });
});

describe('journal 公开操作', () => {
  it('unreadable 标记与清除', () => {
    const journal = new MarketJournal();
    journal.markUnreadable('坏了');
    expect(journal.snapshot(facts, 100).journalError).toBe('坏了');
    journal.clearUnreadable();
    expect(journal.snapshot(facts, 100).journalError).toBeUndefined();
    journal.clearUnreadable();
  });

  it('fail / cancel / overriddenActivity / cancelActivity 各自落状态', () => {
    const journal = new MarketJournal();
    for (const requestId of ['r1', 'r2', 'r3', 'r4']) {
      journal.begin({ requestId, target: 'unit:a', kind: 'installing', landing: 'roster' });
    }
    journal.fail('r1', 'boom', 'unknown');
    journal.cancel('r2');
    journal.overriddenActivity('r3');
    journal.cancelActivity('r4');
    const activity = journal.snapshot(facts, 100).activity;
    expect(activity.find((one) => one.requestId === 'r1')).toMatchObject({
      status: 'failed',
      failure: 'boom',
      reason: 'unknown',
    });
    expect(activity.find((one) => one.requestId === 'r2')).toMatchObject({ status: 'cancelled' });
    expect(activity.find((one) => one.requestId === 'r3')).toMatchObject({
      status: 'overridden',
      failureCode: 'overridden',
    });
    expect(activity.find((one) => one.requestId === 'r4')).toMatchObject({ status: 'cancelled' });
  });

  it('failLandingReads 把读与等待落地的条目一起判失败', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster' });
    journal.landing('r1', '1.0.0');
    journal.readStart({
      readId: 'read1',
      requestId: 'r1',
      purpose: 'landing',
      scope: { mode: 'targets', targets: ['unit:a'] },
    });
    journal.failLandingReads(
      [{ readId: 'read1', target: 'unit:a', requestId: 'r1' }],
      'probe-error',
      100,
    );
    const snapshot = journal.snapshot(facts, 100);
    expect(snapshot.reads.find((one) => one.readId === 'read1')).toMatchObject({
      status: 'failed',
      reason: 'probe-error',
    });
    expect(snapshot.activity.find((one) => one.requestId === 'r1')).toMatchObject({
      status: 'failed',
      failureCode: 'read-failed',
    });
  });

  it('timeoutRunning 按目标或全部把运行中的读判超时', () => {
    const journal = new MarketJournal();
    journal.readStart({ readId: 'all', purpose: 'global', scope: { mode: 'all' } });
    journal.readStart({
      readId: 'target',
      purpose: 'landing',
      scope: { mode: 'targets', targets: ['unit:a'] },
    });
    journal.readStart({
      readId: 'other',
      purpose: 'landing',
      scope: { mode: 'targets', targets: ['unit:b'] },
    });
    journal.timeoutRunning(['unit:a']);
    const snapshot = journal.snapshot(facts, 100);
    expect(snapshot.reads.find((one) => one.readId === 'all')).toMatchObject({
      status: 'failed',
      reason: 'timeout',
    });
    expect(snapshot.reads.find((one) => one.readId === 'target')).toMatchObject({ status: 'failed' });
    expect(snapshot.reads.find((one) => one.readId === 'other')).toMatchObject({ status: 'running' });
    journal.timeoutRunning();
    expect(journal.snapshot(facts, 100).reads.find((one) => one.readId === 'other')).toMatchObject({
      status: 'failed',
      reason: 'timeout',
    });
  });

  it('confirmTarget 对不上安装结果时判失败并把重启标记打回 pending', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster' });
    journal.landing('r1', '1.0.0');
    journal.restartRequired({
      target: 'unit:a',
      kind: 'module',
      requestId: 'r1',
      reason: 'applied',
      version: '1.0.0',
    });
    expect(journal.confirmTarget('unit:a', false, '1.0.0')).toBe(true);
    const snapshot = journal.snapshot(facts, 100);
    expect(snapshot.activity.find((one) => one.requestId === 'r1')).toMatchObject({
      status: 'failed',
      failureCode: 'confirmation-failed',
    });
    expect(snapshot.restartRequired.find((one) => one.target === 'unit:a')?.state).toBe('pending');
  });

  it('unconfirm 有活动条目与只剩重启标记两条路都把标记打回 pending', () => {
    const withEntry = new MarketJournal();
    withEntry.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster' });
    withEntry.landing('r1', '1.0.0');
    withEntry.restartRequired({
      target: 'unit:a',
      kind: 'module',
      requestId: 'r1',
      reason: 'applied',
    });
    withEntry.interrupt();
    withEntry.unconfirm('unit:a');
    const snapshot = withEntry.snapshot(facts, 100);
    expect(snapshot.activity.find((one) => one.requestId === 'r1')).toMatchObject({
      status: 'unconfirmed',
      failureCode: 'confirmation-failed',
    });
    expect(snapshot.restartRequired.find((one) => one.target === 'unit:a')?.state).toBe('pending');

    const onlyRestart = new MarketJournal();
    onlyRestart.restartRequired({
      target: 'plugin:p',
      kind: 'plugin',
      requestId: 'r2',
      reason: 'applied',
    });
    onlyRestart.interrupt();
    onlyRestart.unconfirm('plugin:p');
    expect(onlyRestart.snapshot(facts, 100).restartRequired.find((one) => one.target === 'plugin:p')?.state).toBe(
      'pending',
    );
  });

  it('interrupt 跳过已有标记与同一目标重复条目，并给 workbench 留待落地', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster' });
    journal.begin({ requestId: 'r1b', target: 'unit:a', kind: 'installing', landing: 'roster' });
    journal.begin({ requestId: 'r2', target: 'plugin:p', kind: 'updating', landing: 'plugin' });
    journal.begin({ requestId: 'r3', target: 'workbench:self', kind: 'updating', landing: 'roster' });
    journal.landing('r1', '1.0.0');
    journal.landing('r1b', '1.0.0');
    journal.landing('r2');
    journal.landing('r3');
    journal.restartRequired({
      target: 'plugin:p',
      kind: 'plugin',
      requestId: 'r2',
      reason: 'applied',
    });
    journal.interrupt();
    const snapshot = journal.snapshot(facts, 100);
    expect(snapshot.restartRequired.filter((one) => one.target === 'unit:a')).toHaveLength(1);
    expect(snapshot.restartRequired.find((one) => one.target === 'plugin:p')?.state).toBe('confirming');
    expect(snapshot.activity.find((one) => one.requestId === 'r3')).toMatchObject({
      status: 'awaiting-landing',
    });
  });
});
