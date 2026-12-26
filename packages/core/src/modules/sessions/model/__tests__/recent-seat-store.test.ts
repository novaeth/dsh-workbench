import { describe, expect, it } from 'vitest';
import { createRecentSeatStore } from '../recent-seat-store';

function candidates(...ids: string[]): { id: string; updatedAt: number }[] {
  return ids.map((id, index) => ({ id, updatedAt: ids.length - index }));
}

function rows(...ids: string[]): Record<string, { workspaceId: string | null; workspace: string }> {
  const out: Record<string, { workspaceId: string | null; workspace: string }> = {};
  for (const id of ids) out[id] = { workspaceId: 'w1', workspace: '甲' };
  return out;
}

describe('宿主抢位状态仓库', () => {
  it('★ 空顺序起步：epoch 固定、快照稳定；首次上报铺底算顺序变化', () => {
    const store = createRecentSeatStore({ epoch: 'e1' });
    expect(store.snapshot()).toEqual({ epoch: 'e1', order: [], rows: {} });
    const before = store.snapshot();
    const first = store.report({ candidates: candidates('a', 'b'), active: {}, rows: rows('a', 'b') });
    expect(first.orderChanged).toBe(true);
    expect(first.snapshotChanged).toBe(true);
    expect(first.snapshot).toEqual({ epoch: 'e1', order: ['a', 'b'], rows: rows('a', 'b') });
    expect(store.snapshot()).toBe(first.snapshot);
    expect(before.order).toEqual([]);
  });

  it('★ 重复上报不算变化；只改活动位不算顺序变化、快照引用不变', () => {
    const store = createRecentSeatStore({ epoch: 'e1' });
    const first = store.report({ candidates: candidates('a', 'b'), active: {}, rows: rows('a', 'b') });
    const again = store.report({ candidates: candidates('a', 'b'), active: {}, rows: rows('a', 'b') });
    expect(again.orderChanged).toBe(false);
    expect(again.snapshotChanged).toBe(false);
    expect(again.snapshot).toBe(first.snapshot);
    const bumped = store.report({
      candidates: candidates('a', 'b'),
      active: { b: { pending: false, unread: true, running: false } },
      rows: rows('a', 'b'),
    });
    expect(bumped.orderChanged).toBe(true);
    expect(bumped.snapshot.order).toEqual(['b', 'a']);
    const settled = store.report({ candidates: candidates('a', 'b'), active: {}, rows: rows('a', 'b') });
    expect(settled.orderChanged).toBe(false);
    expect(settled.snapshot).toBe(bumped.snapshot);
    expect(settled.snapshot.order).toEqual(['b', 'a']);
  });

  it('★ 成员离开会改顺序；宿主重启的新仓库从空顺序重新铺底', () => {
    const first = createRecentSeatStore({ epoch: 'e1' });
    first.report({ candidates: candidates('a', 'b', 'c'), active: { c: { pending: true, unread: false, running: false } }, rows: rows('a', 'b', 'c') });
    const pruned = first.report({ candidates: candidates('a', 'b'), active: {}, rows: rows('a', 'b') });
    expect(pruned.orderChanged).toBe(true);
    expect(pruned.snapshot.order).toEqual(['a', 'b']);
    const restarted = createRecentSeatStore({ epoch: 'e2' });
    expect(restarted.snapshot()).toEqual({ epoch: 'e2', order: [], rows: {} });
    const seeded = restarted.report({ candidates: candidates('c', 'a', 'b'), active: {}, rows: rows('c', 'a', 'b') });
    expect(seeded.snapshot).toEqual({ epoch: 'e2', order: ['c', 'a', 'b'], rows: rows('c', 'a', 'b') });
  });

  it('★ 只改行归属元数据也更新快照并标 snapshotChanged，顺序不变', () => {
    const store = createRecentSeatStore({ epoch: 'e1' });
    const first = store.report({
      candidates: candidates('a', 'b'),
      active: {},
      rows: { a: { workspaceId: 'w1', workspace: '甲' }, b: { workspaceId: null, workspace: '' } },
    });
    const renamed = store.report({
      candidates: candidates('a', 'b'),
      active: {},
      rows: { a: { workspaceId: 'w1', workspace: '乙' }, b: { workspaceId: null, workspace: '' } },
    });

    expect(renamed.orderChanged).toBe(false);
    expect(renamed.snapshotChanged).toBe(true);
    expect(renamed.snapshot).not.toBe(first.snapshot);
    expect(renamed.snapshot.rows.a).toEqual({ workspaceId: 'w1', workspace: '乙' });
    const same = store.report({
      candidates: candidates('a', 'b'),
      active: {},
      rows: { a: { workspaceId: 'w1', workspace: '乙' }, b: { workspaceId: null, workspace: '' } },
    });
    expect(same.snapshotChanged).toBe(false);
    expect(same.snapshot).toBe(renamed.snapshot);
  });
});
