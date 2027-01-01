import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { emptyMarketSnapshot } from '../../market/market-rows/market-display';
import {
  createMarketSnapshotClientStore,
  type MarketSnapshotClientStore,
} from '../../market/hooks/market-snapshot-store';
import { createMarketSnapshotGuard, type MarketSnapshotGuard } from '../../market/hooks/market-snapshot-guard';

const SERVER_NOW = 1_000_000;

function snapshotOf(revision: number, epoch: string, serverNow = SERVER_NOW): MarketSnapshot {
  return { ...emptyMarketSnapshot(), revision, epoch, serverNow };
}

function ok(value: MarketSnapshot): ApiResponse<MarketSnapshot> {
  return { ok: true, ...value };
}

function failure(): ApiResponse<MarketSnapshot> {
  return { ok: false, error: { code: 'network', message: 'Failed to fetch' } };
}

interface Pending {
  resolve: (value: ApiResponse<MarketSnapshot>) => void;
  reject: (error: unknown) => void;
  signal: AbortSignal;
}

const pending: Pending[] = [];
const factListeners = new Set<() => void>();

function readSnapshot(signal: AbortSignal): Promise<ApiResponse<MarketSnapshot>> {
  return new Promise((resolve, reject) => {
    pending.push({ resolve, reject, signal });
  });
}

function subscribeFact(listener: () => void): () => void {
  factListeners.add(listener);
  return () => {
    factListeners.delete(listener);
  };
}

function refreshFact(): void {
  for (const listener of [...factListeners]) listener();
}

interface MountedSnapshot {
  last: () => ResourceState<MarketSnapshot>;
  unsubscribe: () => void;
}

const live: MountedSnapshot[] = [];

function mountSnapshot(guard: MarketSnapshotGuard = createMarketSnapshotGuard()): MountedSnapshot {
  const store: MarketSnapshotClientStore = createMarketSnapshotClientStore({
    read: readSnapshot,
    subscribeFact,
    guard,
  });
  const unsubscribe = store.subscribe(() => {});
  const mounted = { last: () => store.getSnapshot(), unsubscribe };
  live.push(mounted);
  return mounted;
}

async function settle(): Promise<void> {
  for (let round = 0; round < 20; round += 1) await Promise.resolve();
}

afterEach(async () => {
  for (const mounted of live.splice(0).reverse()) mounted.unsubscribe();
  for (const call of pending.splice(0)) call.resolve(ok(snapshotOf(0, 'teardown')));
  await settle();
  factListeners.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('快照命中 revision 守护时', () => {
  it('★ 把共享 guard 的已知最新快照落地：不再停在 loading', async () => {
    const epoch = 'guard-loading';
    const guard = createMarketSnapshotGuard();
    const left = mountSnapshot(guard);
    const right = mountSnapshot(guard);
    await settle();
    expect(pending).toHaveLength(2);

    pending[0]?.resolve(ok(snapshotOf(12, epoch)));
    await settle();
    pending[1]?.resolve(ok(snapshotOf(11, epoch)));
    await settle();

    expect(left.last().phase).toBe('ready');
    expect(left.last().value?.revision).toBe(12);
    expect(right.last().phase).toBe('ready');
    expect(right.last().value?.revision).toBe(12);
    expect(pending).toHaveLength(2);
  });

  it('★ 已有一份旧值的入口命中守护时也前进到已知最新', async () => {
    const epoch = 'guard-ready';
    const guard = createMarketSnapshotGuard();
    const left = mountSnapshot(guard);
    const right = mountSnapshot(guard);
    await settle();
    pending[0]?.resolve(ok(snapshotOf(20, epoch)));
    pending[1]?.resolve(ok(snapshotOf(20, epoch)));
    await settle();
    expect(right.last().value?.revision).toBe(20);

    refreshFact();
    await settle();
    pending[2]?.resolve(ok(snapshotOf(22, epoch)));
    await settle();
    pending[3]?.resolve(ok(snapshotOf(21, epoch)));
    await settle();

    expect(left.last().value?.revision).toBe(22);
    expect(right.last().value?.revision).toBe(22);
    expect(pending).toHaveLength(4);
  });

  it('★ epoch 换了之后不会把旧 epoch 的快照塞回新页面', async () => {
    const oldEpoch = 'epoch-before';
    const newEpoch = 'epoch-after';
    const guard = createMarketSnapshotGuard();
    const left = mountSnapshot(guard);
    const right = mountSnapshot(guard);
    await settle();
    pending[0]?.resolve(ok(snapshotOf(40, oldEpoch)));
    pending[1]?.resolve(ok(snapshotOf(40, oldEpoch)));
    await settle();

    refreshFact();
    await settle();
    pending[2]?.resolve(ok(snapshotOf(5, newEpoch)));
    await settle();
    pending[3]?.resolve(ok(snapshotOf(4, newEpoch)));
    await settle();

    expect(left.last().value?.epoch).toBe(newEpoch);
    expect(left.last().value?.revision).toBe(5);
    expect(right.last().value?.epoch).toBe(newEpoch);
    expect(right.last().value?.revision).toBe(5);
    expect(pending).toHaveLength(4);
  });
});

describe('快照读在飞时的事实变化', () => {
  it('★ 排队而不是吞掉：落地后再补一次读', async () => {
    const epoch = 'queued';
    const one = mountSnapshot();
    await settle();
    expect(pending).toHaveLength(1);

    refreshFact();
    await settle();
    expect(pending).toHaveLength(1);

    pending[0]?.resolve(ok(snapshotOf(30, epoch)));
    await settle();
    expect(one.last().value?.revision).toBe(30);
    expect(pending).toHaveLength(2);

    pending[1]?.resolve(ok(snapshotOf(31, epoch)));
    await settle();
    expect(one.last().phase).toBe('ready');
    expect(one.last().value?.revision).toBe(31);
    expect(pending).toHaveLength(2);
  });

  it('失败路径的重试不受影响：仍是 2 秒一次、最多三次尝试', async () => {
    vi.useFakeTimers();
    const one = mountSnapshot();
    await settle();
    expect(pending).toHaveLength(1);

    pending[0]?.resolve(failure());
    await settle();
    expect(one.last().phase).toBe('error');

    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(pending).toHaveLength(2);

    pending[1]?.resolve(failure());
    await settle();
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(pending).toHaveLength(3);

    pending[2]?.resolve(failure());
    await settle();
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(pending).toHaveLength(3);
  });

  it('★ 超时中止那次读并记 timeout 失败，随后照常重试', async () => {
    vi.useFakeTimers();
    const one = mountSnapshot();
    await settle();
    expect(pending).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(pending[0]?.signal.aborted).toBe(true);
    pending[0]?.reject(new Error('The operation was aborted'));
    await settle();
    expect(one.last().phase).toBe('error');
    expect(one.last().error?.code).toBe('timeout');

    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(pending).toHaveLength(2);
  });
});

describe('快照失败自动重试预算', () => {
  it('★ 一次成功把预算归零：失败 → 成功 → 再失败，第三次失败仍会自动重试', async () => {
    vi.useFakeTimers();
    const one = mountSnapshot();
    await settle();
    expect(pending).toHaveLength(1);

    pending[0]?.resolve(failure());
    await settle();
    expect(one.last().phase).toBe('error');
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(pending).toHaveLength(2);

    pending[1]?.resolve(failure());
    await settle();
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(pending).toHaveLength(3);

    pending[2]?.resolve(ok(snapshotOf(60, 'budget-reset')));
    await settle();
    expect(one.last().phase).toBe('ready');
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(pending).toHaveLength(3);

    refreshFact();
    await settle();
    expect(pending).toHaveLength(4);
    pending[3]?.resolve(failure());
    await settle();
    expect(one.last().phase).toBe('error');
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(pending).toHaveLength(5);
  });
});

describe('多入口共享语义不回归', () => {
  it('★ 三个入口各至多一条在飞；在飞期间的刷新落地后各补一次', async () => {
    const epoch = 'shared';
    const guard = createMarketSnapshotGuard();
    const a = mountSnapshot(guard);
    const b = mountSnapshot(guard);
    const c = mountSnapshot(guard);
    await settle();
    expect(pending).toHaveLength(3);

    refreshFact();
    await settle();
    expect(pending).toHaveLength(3);

    for (const call of [...pending]) call.resolve(ok(snapshotOf(40, epoch)));
    await settle();
    expect(pending).toHaveLength(6);
    for (const one of [a, b, c]) expect(one.last().value?.revision).toBe(40);

    for (const call of pending.slice(3)) call.resolve(ok(snapshotOf(41, epoch)));
    await settle();
    for (const one of [a, b, c]) {
      expect(one.last().phase).toBe('ready');
      expect(one.last().value?.revision).toBe(41);
    }

    refreshFact();
    await settle();
    expect(pending).toHaveLength(9);
  });
});
