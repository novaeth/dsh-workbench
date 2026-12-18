import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { backfillEntry, resultOf } from '@/shared/api/host/market/market-journal-backfill';

const base = (over: Partial<ActivityEntry>): ActivityEntry =>
  ({
    requestId: 'r1',
    target: 'unit:a',
    kind: 'installing',
    status: 'succeeded',
    landing: 'roster',
    startedAt: 10,
    ...over,
  }) as ActivityEntry;

describe('旧 journal 回填', () => {
  it('按 kind/target/result 回填 verb 与 outcome', () => {
    expect(backfillEntry(base({ result: 'installed' }))).toMatchObject({
      verb: 'install',
      outcome: { kind: 'module', unit: 'a', state: 'installed' },
    });
    expect(backfillEntry(base({ target: 'plugin:@p/x', kind: 'removing', result: 'removed' }))).toMatchObject({
      verb: 'remove',
      outcome: { kind: 'plugin', pkg: '@p/x', state: 'removed' },
    });
  });

  it('failed 旧条目补 write-failed，未知目标不伪造 outcome', () => {
    const failed = backfillEntry(base({ status: 'failed', failure: 'boom', target: 'what:ever' }));
    expect(failed.failureCode).toBe('write-failed');
    expect(failed.outcome).toBeUndefined();
  });

  it('resultOf 从 outcome 派生 result', () => {
    expect(resultOf({ kind: 'module', unit: 'a', state: 'removed' })).toBe('removed');
    expect(resultOf({ kind: 'plugin', pkg: 'p', state: 'kept' })).toBe('removed');
    expect(resultOf({ kind: 'dismiss' })).toBeUndefined();
  });
});
