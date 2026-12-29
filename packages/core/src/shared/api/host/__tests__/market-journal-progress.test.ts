import { describe, expect, it } from 'vitest';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createMarketJournal, type MarketJournal } from '@/shared/api/host/market/market-journal';

const facts: MarketSnapshotFacts = {
  installed: [],
  versions: [],
  plugins: [],
  workbenchVersion: null,
  selfUpdate: null,
  capabilities: null,
};

function started(): MarketJournal {
  const journal = createMarketJournal();
  journal.activity.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster' });
  return journal;
}

describe('journal 进度', () => {
  it('activityProgress 更新条目，且只按进度事实记一次', () => {
    const journal = started();
    const reasons: string[] = [];
    journal.snapshot.subscribe((reason) => reasons.push(reason));
    const before = journal.snapshot.snapshot(facts).revision;

    journal.activity.activityProgress('r1', { kind: 'steps', done: 1, total: 6, stage: 'download', at: 10 });

    const snapshot = journal.snapshot.snapshot(facts, 20);
    expect(snapshot.revision).toBe(before + 1);
    expect(snapshot.activity[0]?.progress).toEqual({ kind: 'steps', done: 1, total: 6, stage: 'download', at: 10 });
    expect(reasons).toEqual(['progress']);
  });

  it('★ 进度轨迹保留计划号，回退标 reset，能区分换阶段和重试', () => {
    const journal = started();
    journal.activity.activityProgress('r1', {
      kind: 'steps',
      done: 6,
      total: 7,
      stage: 'execute',
      action: 'install-deps',
      planId: 'plan-a',
      at: 10,
    });
    journal.activity.activityProgress('r1', {
      kind: 'steps',
      done: 0,
      total: 2,
      stage: 'execute',
      action: 'install-plugin',
      planId: 'plan-b',
      at: 11,
    });

    const all = journal.snapshot.journalSnapshot(12, true).progressTrace ?? [];
    expect(all[0]).toMatchObject({ type: 'begin', requestId: 'r1', target: 'unit:a' });
    const trace = all.filter((one) => one.type === 'progress');
    expect(trace).toHaveLength(2);
    expect(trace[0]).toMatchObject({ planId: 'plan-a', done: 6, total: 7, reset: false });
    expect(trace[1]).toMatchObject({ planId: 'plan-b', done: 0, total: 2, reset: true });
  });

  it('终态条目不再带进度，快照与持久化都清掉', () => {
    const journal = started();
    journal.activity.activityProgress('r1', { kind: 'steps', done: 3, total: 6, stage: 'link', at: 10 });
    journal.activity.setOutcome('r1', { outcome: { kind: 'module', unit: 'a', state: 'installed' }, terminal: true });

    expect(journal.snapshot.snapshot(facts, 20).activity[0]?.progress).toBeUndefined();
    expect(JSON.parse(journal.snapshot.serialize()).activity[0]?.progress).toBeUndefined();
  });

  it('读进度只对进行中的读生效，读结束后清掉', async () => {
    const journal = createMarketJournal();
    let release!: () => void;
    const pending = journal.reads.track(
      {
        purpose: 'check',
        scope: { mode: 'all' },
        progress: { kind: 'targets', done: 0, total: 2, at: 1 },
      },
      (report) => {
        report({ kind: 'targets', done: 1, total: 2, stage: 'check', at: 2 });
        return new Promise<{ readonly outcome: 'unchecked'; readonly value: undefined }>((resolve) => {
          release = () => resolve({ outcome: 'unchecked', value: undefined });
        });
      },
    );
    expect(journal.snapshot.journalSnapshot(3).reads[0]?.progress).toEqual({
      kind: 'targets',
      done: 1,
      total: 2,
      stage: 'check',
      at: 2,
    });

    release();
    await pending;
    expect(journal.snapshot.journalSnapshot(5).reads[0]?.progress).toMatchObject({ done: 1, total: 2 });
  });

  it('journalSnapshot 不带 facts，但带 activity 与 reads', () => {
    const journal = started();
    journal.reads.track({ purpose: 'global', scope: { mode: 'all' } }, () => ({
      outcome: 'concluded',
      value: undefined,
    }));
    const view = journal.snapshot.journalSnapshot(9);

    expect('facts' in view).toBe(false);
    expect(view.activity).toHaveLength(1);
    expect(view.reads).toHaveLength(1);
    expect(view.serverNow).toBe(9);
  });
});
