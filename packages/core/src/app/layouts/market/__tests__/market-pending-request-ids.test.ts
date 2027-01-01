import { describe, expect, it } from 'vitest';
import { pendingRequestIdsOf, type Pending } from '../market-rows/market-pending-rows';

function pendingOf(extra: Pick<Pending, 'requestId' | 'requestIds'>): Pending {
  return { id: 'row', action: 'install', ...extra };
}

describe('Pending 的 requestIds 归一', () => {
  it('没有 requestIds 且没有 requestId 时为 []', () => {
    expect(pendingRequestIdsOf(pendingOf({}))).toEqual([]);
  });

  it('空数组的 requestIds 回退到单条 requestId', () => {
    expect(pendingRequestIdsOf(pendingOf({ requestId: 'r1', requestIds: [] }))).toEqual(['r1']);
  });

  it('没有 requestId 时为空数组', () => {
    expect(pendingRequestIdsOf(pendingOf({ requestIds: [] }))).toEqual([]);
  });

  it('只有 requestId 时为单条', () => {
    expect(pendingRequestIdsOf(pendingOf({ requestId: 'r1' }))).toEqual(['r1']);
  });

  it('非空 requestIds 优先于 requestId', () => {
    expect(pendingRequestIdsOf(pendingOf({ requestId: 'r1', requestIds: ['r2', 'r3'] }))).toEqual(['r2', 'r3']);
  });
});
