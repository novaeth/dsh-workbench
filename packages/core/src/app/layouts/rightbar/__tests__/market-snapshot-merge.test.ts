import { describe, expect, it } from 'vitest';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { mergeMarketSnapshot } from '../../market/market-state/market-snapshot-merge';

const facts: MarketSnapshot['facts'] = {
  installed: [],
  versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }],
  plugins: [],
  workbenchVersion: null,
  selfUpdate: null,
  capabilities: null,
};

function base(): MarketSnapshot {
  return { revision: 5, epoch: 'e1', serverNow: 100, facts, activity: [], reads: [], restartRequired: [] };
}

function journal(overrides: Partial<MarketJournalSnapshot> = {}): MarketJournalSnapshot {
  return { revision: 6, epoch: 'e1', serverNow: 200, activity: [], reads: [], restartRequired: [], ...overrides };
}

describe('合成快照与轻量台账', () => {
  it('没有台账读时保持快照原样', () => {
    const snapshot = base();
    expect(mergeMarketSnapshot(snapshot, undefined)).toBe(snapshot);
  });

  it('台账比快照旧或换纪元时不覆盖', () => {
    const older = journal({ revision: 4 });
    const otherEpoch = journal({ epoch: 'e2' });
    expect(mergeMarketSnapshot(base(), older)).toEqual(base());
    expect(mergeMarketSnapshot(base(), otherEpoch)).toEqual(base());
  });

  it('台账与快照同版本时以快照为准：旧台账不能盖掉刚刷回来的终态', () => {
    const snapshot = base();
    expect(mergeMarketSnapshot(snapshot, journal({ revision: 5 }))).toBe(snapshot);
  });

  it('台账更新时只覆盖台账字段，facts 仍来自快照', () => {
    const merged = mergeMarketSnapshot(
      base(),
      journal({
        activity: [{ requestId: 'r1', target: 'unit:a', kind: 'installing', status: 'working', landing: 'roster', startedAt: 1 }],
        reads: [{ readId: 'read1', purpose: 'check', scope: { mode: 'all' }, status: 'running', startedAt: 2 }],
      }),
    );

    expect(merged.revision).toBe(6);
    expect(merged.serverNow).toBe(200);
    expect(merged.facts).toBe(facts);
    expect(merged.activity).toHaveLength(1);
    expect(merged.reads).toHaveLength(1);
  });
});
