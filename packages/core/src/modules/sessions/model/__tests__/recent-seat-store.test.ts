import { describe, expect, it } from 'vitest';
import { createRecentSeatStore } from '../recent-seat-store';

function candidates(...ids: string[]): { id: string; updatedAt: number }[] {
  return ids.map((id, index) => ({ id, updatedAt: ids.length - index }));
}

describe('宿主抢位状态仓库', () => {
  it('★ 空顺序起步：epoch 固定、快照稳定；首次上报铺底算顺序变化', () => {
    const store = createRecentSeatStore({ epoch: 'e1' });
    expect(store.snapshot()).toEqual({ epoch: 'e1', order: [] });
    const before = store.snapshot();
    const first = store.report({ candidates: candidates('a', 'b'), active: {} });
    expect(first.orderChanged).toBe(true);
    expect(first.snapshot).toEqual({ epoch: 'e1', order: ['a', 'b'] });
    expect(store.snapshot()).toBe(first.snapshot);
    expect(before.order).toEqual([]);
  });

  it('★ 重复上报不算变化；只改活动位不算顺序变化、快照引用不变', () => {
    const store = createRecentSeatStore({ epoch: 'e1' });
    const first = store.report({ candidates: candidates('a', 'b'), active: {} });
    const again = store.report({ candidates: candidates('a', 'b'), active: {} });
    expect(again.orderChanged).toBe(false);
    expect(again.snapshot).toBe(first.snapshot);
    const bumped = store.report({
      candidates: candidates('a', 'b'),
      active: { b: { pending: false, unread: true, running: false } },
    });
    expect(bumped.orderChanged).toBe(true);
    expect(bumped.snapshot.order).toEqual(['b', 'a']);
    const settled = store.report({ candidates: candidates('a', 'b'), active: {} });
    expect(settled.orderChanged).toBe(false);
    expect(settled.snapshot).toBe(bumped.snapshot);
    expect(settled.snapshot.order).toEqual(['b', 'a']);
  });

  it('★ 成员离开会改顺序；宿主重启的新仓库从空顺序重新铺底', () => {
    const first = createRecentSeatStore({ epoch: 'e1' });
    first.report({ candidates: candidates('a', 'b', 'c'), active: { c: { pending: true, unread: false, running: false } } });
    const pruned = first.report({ candidates: candidates('a', 'b'), active: {} });
    expect(pruned.orderChanged).toBe(true);
    expect(pruned.snapshot.order).toEqual(['a', 'b']);
    const restarted = createRecentSeatStore({ epoch: 'e2' });
    expect(restarted.snapshot()).toEqual({ epoch: 'e2', order: [] });
    const seeded = restarted.report({ candidates: candidates('c', 'a', 'b'), active: {} });
    expect(seeded.snapshot).toEqual({ epoch: 'e2', order: ['c', 'a', 'b'] });
  });
});
