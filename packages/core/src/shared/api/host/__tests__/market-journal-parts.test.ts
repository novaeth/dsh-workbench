import { describe, expect, it } from 'vitest';
import type { ActivityEntry, ReadEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createActivityLedger, traceOfProgress } from '@/shared/api/host/market/market-journal-activity';
import { createJournalPersistence } from '@/shared/api/host/market/market-journal-persist';
import { createLandingBook } from '@/shared/api/host/market/market-landing-book';
import { createReadTracker } from '@/shared/api/host/market/market-journal-reads';
import { createRestartBook, restartKindOf } from '@/shared/api/host/market/market-journal-restart';

describe('journal 按记录类别拆开：账本 / 读跟踪 / 重启各自可单测', () => {
  it('活动账本单独摆：终态落账只清本目标的待重启，不依赖读票与持久化', () => {
    const bumps: Array<string | undefined> = [];
    const cleared: string[] = [];
    const ledger = createActivityLedger({
      bump: (reason) => bumps.push(reason),
      clearRestart: (target) => cleared.push(target),
    });
    ledger.begin({
      requestId: 'r1',
      target: 'unit:a',
      kind: 'installing',
      landing: 'roster',
      startedAt: 10,
      verb: 'install',
    });
    ledger.landing('r1', '2.0.0', undefined, undefined, 20);
    ledger.landed('r1');

    expect(ledger.activityOf('r1')).toMatchObject({
      status: 'succeeded',
      version: '2.0.0',
      result: 'installed',
    });
    expect(cleared).toEqual(['unit:a']);
    expect(bumps).toHaveLength(3);
    expect(ledger.traces().map((trace) => trace.type)).toEqual(['begin', 'landing', 'terminal']);
  });

  it('读跟踪单独摆：进度只写进行中的读，完成后清进度可另换内存', async () => {
    let release!: () => void;
    const tracker = createReadTracker({ bump: () => undefined });
    const pending = tracker.track(
      { purpose: 'check', scope: { mode: 'all' } },
      (report) => {
        report({ kind: 'targets', done: 1, total: 2, at: 2 });
        return new Promise<{ readonly outcome: 'unchecked'; readonly value: undefined }>((resolve) => {
          release = () => resolve({ outcome: 'unchecked', value: undefined });
        });
      },
    );
    expect(tracker.list()[0]).toMatchObject({
      status: 'running',
      progress: { kind: 'targets', done: 1, total: 2, at: 2 },
    });
    release();
    await pending;
    expect(tracker.list()[0]).toMatchObject({ status: 'completed', outcome: 'unchecked' });
    expect(() =>
      tracker.track({ purpose: 'global', scope: { mode: 'all' }, failure: 'timeout' }, () => {
        throw new Error('outage');
      }),
    ).toThrow('outage');
    expect(tracker.list()[1]).toMatchObject({ status: 'failed', reason: 'timeout' });

    tracker.replace([
      {
        readId: 'old',
        purpose: 'global',
        scope: { mode: 'all' },
        status: 'running',
        startedAt: 1,
      } as ReadEntry,
    ]);
    tracker.interrupt();
    expect(tracker.list()[0]?.status).toBe('interrupted');
  });

  it('重启记录单独摆：按 target 去重，interrupt 从待落地条目补记录并把 pending 打成 confirming', () => {
    let bumps = 0;
    const book = createRestartBook({
      bump: () => {
        bumps += 1;
      },
    });
    book.restartRequired({ target: 'plugin:p', kind: 'plugin', requestId: 'r1', reason: 'applied' });
    book.restartRequired({ target: 'plugin:p', kind: 'plugin', requestId: 'r1', reason: 'applied' });
    expect(book.list()).toHaveLength(1);
    expect(bumps).toBe(1);

    const entry = (requestId: string, target: string, kind: ActivityEntry['kind'], status: ActivityEntry['status']): ActivityEntry =>
      ({ requestId, target, kind, status, landing: 'roster', startedAt: 10 }) as ActivityEntry;
    book.interrupt([
      entry('r2', 'unit:a', 'updating', 'awaiting-landing'),
      entry('r3', 'unit:a', 'updating', 'awaiting-landing'),
      entry('r4', 'unit:b', 'removing', 'awaiting-landing'),
      entry('r5', 'workbench:self', 'updating', 'awaiting-landing'),
    ]);

    expect(book.list().find((record) => record.target === 'unit:a')).toMatchObject({
      kind: 'module',
      state: 'confirming',
      reason: 'interrupted',
    });
    expect(book.list().find((record) => record.target === 'plugin:p')?.state).toBe('confirming');
    expect(book.list().some((record) => record.target === 'unit:b' || record.target === 'workbench:self')).toBe(false);
    expect(restartKindOf('shared:lib:git')).toBe('shared');

    book.clearTarget('unit:a');
    expect(book.list().some((record) => record.target === 'unit:a')).toBe(false);
  });

  it('持久化单独摆：revision / epoch / 不可读标记自己持有，serialize 只投影三份记录', () => {
    let bumps = 0;
    const activity = createActivityLedger({ bump: () => undefined, clearRestart: () => undefined });
    const reads = createReadTracker({ bump: () => undefined });
    const restart = createRestartBook({ bump: () => undefined });
    const landingBook = createLandingBook({
      activity: () => activity.list(),
      restart: () => restart.list(),
      updateActivity: () => undefined,
      updateRestart: () => undefined,
      landed: () => undefined,
      failActivity: () => undefined,
      bump: () => undefined,
    });
    const persistence = createJournalPersistence({
      activity,
      reads,
      restart,
      landingBook,
      bump: () => {
        bumps += 1;
      },
    });
    activity.begin({
      requestId: 'r1',
      target: 'unit:a',
      kind: 'installing',
      landing: 'roster',
      startedAt: 10,
    });
    persistence.bumpRevision();
    expect(JSON.parse(persistence.serialize())).toMatchObject({
      revision: 1,
      epoch: 'e0',
      activity: [{ requestId: 'r1' }],
      reads: [],
      restartRequired: [],
    });
    persistence.interrupt();
    expect(persistence.epoch()).toBe('e1');
    expect(activity.activityOf('r1')?.status).toBe('interrupted');
    persistence.markUnreadable('bad json');
    expect(persistence.unreadable()).toBe('bad json');
    persistence.clearUnreadable();
    expect(persistence.unreadable()).toBeUndefined();
    expect(bumps).toBe(3);
  });

  it('traceOfProgress：一份进度样本投成进度轨迹，kind / part / category 不进轨迹，retry* 与reset 一并带上', () => {
    const trace = traceOfProgress(
      'r1',
      { target: 'unit:a', kind: 'installing' },
      {
        kind: 'steps',
        done: 2,
        total: 5,
        stage: 'execute',
        part: 'modules',
        category: 'install',
        action: 'install-deps',
        planId: 'plan-a',
        source: 'install',
        site: 'stack',
        retryReason: 'store-mismatch',
        retryDetail: 'leftover',
        retryCommand: 'pnpm add x',
        at: 42,
      },
      true,
    );
    expect(trace).toEqual({
      type: 'progress',
      requestId: 'r1',
      target: 'unit:a',
      kind: 'installing',
      planId: 'plan-a',
      done: 2,
      total: 5,
      stage: 'execute',
      action: 'install-deps',
      source: 'install',
      site: 'stack',
      retryReason: 'store-mismatch',
      retryDetail: 'leftover',
      retryCommand: 'pnpm add x',
      at: 42,
      reset: true,
    });
  });
});
