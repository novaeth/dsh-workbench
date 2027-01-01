import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { emptyMarketSnapshot } from '../../market/market-rows/market-display';
import { createMarketSnapshotGuard } from '../../market/hooks/market-snapshot-guard';

function snapshotOf(revision: number, epoch: string, serverNow = 1_000): MarketSnapshot {
  return { ...emptyMarketSnapshot(), revision, epoch, serverNow };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MarketSnapshotGuard', () => {
  it('★ 首次接受快照并记住服务端时间作为会话起点', () => {
    const guard = createMarketSnapshotGuard();
    const first = snapshotOf(10, 'epoch-a', 5_000);

    expect(guard.startedAt(999)).toBe(999);
    expect(guard.accept(first)).toEqual({ accepted: true, snapshot: first });
    expect(guard.startedAt(999)).toBe(5_000);
  });

  it('★ 会话起点默认读 Date.now，接受后固定为首次 serverNow', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(111);
    const guard = createMarketSnapshotGuard();

    expect(guard.startedAt()).toBe(111);
    now.mockReturnValue(222);
    guard.accept(snapshotOf(1, 'epoch-a', 5_000));
    expect(guard.startedAt()).toBe(5_000);
  });

  it('★ 同 epoch 接受更高 revision，较旧 revision 回退到已知最新', () => {
    const guard = createMarketSnapshotGuard();
    const latest = snapshotOf(20, 'epoch-a', 5_000);
    guard.accept(latest);

    expect(guard.accept(snapshotOf(21, 'epoch-a')).accepted).toBe(true);
    expect(guard.accept(snapshotOf(19, 'epoch-a', 4_000))).toEqual({
      accepted: false,
      snapshot: snapshotOf(21, 'epoch-a'),
    });
    expect(guard.startedAt()).toBe(5_000);
  });

  it('★ 换 epoch 后接受新快照，即使 revision 更小', () => {
    const guard = createMarketSnapshotGuard();
    guard.accept(snapshotOf(40, 'epoch-a', 5_000));
    const next = snapshotOf(5, 'epoch-b', 6_000);

    expect(guard.accept(next)).toEqual({ accepted: true, snapshot: next });
    expect(guard.startedAt()).toBe(5_000);
    expect(guard.accept(snapshotOf(4, 'epoch-b'))).toEqual({
      accepted: false,
      snapshot: next,
    });
  });

  it('★ 不同 guard 不共享 epoch / revision / 会话起点', () => {
    const left = createMarketSnapshotGuard();
    const right = createMarketSnapshotGuard();
    left.accept(snapshotOf(20, 'epoch-a', 5_000));

    const rightFirst = snapshotOf(5, 'epoch-a', 6_000);
    expect(right.accept(rightFirst)).toEqual({ accepted: true, snapshot: rightFirst });
    expect(right.startedAt(777)).toBe(6_000);
    expect(left.startedAt(777)).toBe(5_000);
  });
});
