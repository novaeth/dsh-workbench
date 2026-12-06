import { describe, expect, it } from 'vitest';
import { emptyMarketFacts, MarketJournal } from '@/shared/api/host/market-journal';
import { journalIntentOf, restartKindOf, WORKING_MAX_AGE_MS } from '@/shared/api/host/market-journal-kit';

const facts = emptyMarketFacts();

describe('宿主市场 journal', () => {
  it('把写请求映射到 target / kind / landing', () => {
    expect(journalIntentOf({ action: 'install', unit: 'a' })).toEqual({ target: 'unit:a', kind: 'installing', landing: 'roster' });
    expect(journalIntentOf({ action: 'install-bundle', spec: 'pkg@1' })?.target).toBe('spec:pkg@1');
    expect(journalIntentOf({ action: 'update-plugin', name: '@p/hello' })?.target).toBe('plugin:@p/hello');
    expect(journalIntentOf({ action: 'update-workbench' })?.target).toBe('workbench:self');
    expect(journalIntentOf({ action: 'update-dependency', id: 'git' })?.target).toBe('shared:lib:git');
    expect(journalIntentOf({ action: 'update-dependency', id: 'lib:opencli-workflow' })?.target).toBe(
      'shared:lib:opencli-workflow',
    );
    expect(journalIntentOf({ action: 'cancel-install', requestId: 'r1' })).toBeNull();
    expect(restartKindOf('plugin:@p/hello')).toBe('plugin');
    expect(restartKindOf('shared:lib:git')).toBe('shared');
    expect(restartKindOf('unit:a')).toBe('module');
  });

  it('★★ 落地读超时只是重试，不把 activity 判失败', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 0 });
    journal.landing('r1');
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
    journal.landed('r1', 'installed');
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
    journal.landed('r1', 'installed');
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
    journal.landing('r1');
    const reads = journal.beginLandingReads(810);
    journal.completeLandingReads(reads, () => true, 810);
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded', result: 'removed' });
  });

  it('落地读按退避排，失败只标 not-landed 不落结论', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: 0 });
    journal.landing('r1');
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
    journal.landing('r1');
    const reads = journal.beginLandingReads(800);
    journal.completeLandingReads(reads, () => false, 800);
    journal.exhaust(600_000);
    const snapshot = journal.snapshot(facts, 600_000);
    expect(snapshot.activity[0]).toMatchObject({ status: 'unconfirmed', reason: 'unknown' });
  });

  it('保留最近终态，清掉过期记录', () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'old', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 0 });
    journal.landed('old', 'installed');
    journal.begin({ requestId: 'new', target: 'unit:b', kind: 'installing', landing: 'roster', startedAt: 8 * 24 * 60 * 60 * 1000 });
    journal.landed('new', 'installed');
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
});
