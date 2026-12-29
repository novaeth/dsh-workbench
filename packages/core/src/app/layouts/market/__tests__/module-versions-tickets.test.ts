import { describe, expect, it } from 'vitest';
import { createReadTickets } from '../market/module-versions-tickets';

describe('createReadTickets', () => {
  it('★ 一次全量检查给每个 part 开一张票，check 票带 checkSeq', () => {
    const tickets = createReadTickets();
    const opened = tickets.open({ kind: 'check', force: false, scope: 'all' });

    expect(opened).toHaveLength(2);
    expect(opened.map((ticket) => ticket.part)).toEqual(['modules', 'plugins']);
    expect(opened[0]).toMatchObject({ check: true, force: false, epoch: 0, seq: 1, checkSeq: 1 });
    expect(opened[1]).toMatchObject({ check: true, force: false, epoch: 0, seq: 1, checkSeq: 1 });
  });

  it('★ 数据票被后来的数据票盖掉，检查票不被非强制票盖', () => {
    const tickets = createReadTickets();
    const first = tickets.open({ kind: 'data', force: false, scope: 'modules' })[0]!;
    const second = tickets.open({ kind: 'source', force: false, scope: 'modules' })[0]!;
    expect(tickets.superseded(first)).toBe(true);
    expect(tickets.superseded(second)).toBe(false);

    const checkFirst = tickets.open({ kind: 'check', force: false, scope: 'modules' })[0]!;
    const checkSecond = tickets.open({ kind: 'check', force: false, scope: 'modules' })[0]!;
    expect(tickets.superseded(checkFirst)).toBe(false);
    expect(tickets.superseded(checkSecond)).toBe(false);

    const forced = tickets.open({ kind: 'check', force: true, scope: 'modules' })[0]!;
    expect(tickets.superseded(checkSecond)).toBe(true);
    expect(tickets.superseded(forced)).toBe(false);
  });

  it('★ 强制票之后开的非强制票不被旧强制票影响', () => {
    const tickets = createReadTickets();
    const forced = tickets.open({ kind: 'check', force: true, scope: 'all' });
    const later = tickets.open({ kind: 'check', force: false, scope: 'all' });
    expect(tickets.superseded(forced[0]!)).toBe(false);
    expect(tickets.superseded(later[0]!)).toBe(false);
  });

  it('★ 票记下开票时的 epoch，bumpEpoch 只动当前 epoch', () => {
    const tickets = createReadTickets();
    const before = tickets.open({ kind: 'check', force: true, scope: 'modules' })[0]!;
    expect(before.epoch).toBe(0);
    tickets.bumpEpoch();
    expect(tickets.epoch()).toBe(1);
    const after = tickets.open({ kind: 'check', force: true, scope: 'modules' })[0]!;
    expect(after.epoch).toBe(1);
  });

  it('★ 旧票落地不熄灭新票的转圈；最新票落地按 ok 记 checkedAt', () => {
    const tickets = createReadTickets();
    tickets.markChecking('modules');
    const old = tickets.open({ kind: 'check', force: false, scope: 'modules' })[0]!;
    const fresh = tickets.open({ kind: 'check', force: false, scope: 'modules' })[0]!;

    const late = tickets.land(old, { ok: true, at: 100 });
    expect(late).toEqual({ checking: true, failed: false, checkedAt: 100 });

    const settled = tickets.land(fresh, { ok: false, at: 200 });
    expect(settled).toEqual({ checking: false, failed: true, checkedAt: 100 });

    const ok = tickets.land(fresh, { ok: true, at: 300 });
    expect(ok).toEqual({ checking: false, failed: false, checkedAt: 300 });
  });

  it('★ release 只放下最新票那颗还在转的椅子，座位没变返回 undefined', () => {
    const tickets = createReadTickets();
    tickets.markChecking('modules');
    const old = tickets.open({ kind: 'check', force: false, scope: 'modules' })[0]!;
    const fresh = tickets.open({ kind: 'check', force: false, scope: 'modules' })[0]!;

    expect(tickets.release(old)).toBeUndefined();
    expect(tickets.release(fresh)).toEqual({ checking: false, failed: false, checkedAt: null });
    expect(tickets.release(fresh)).toBeUndefined();
  });

  it('★ 标记检查按 scope 点灯并保留 allChecking', () => {
    const tickets = createReadTickets();
    const plain = tickets.markChecking('plugins');
    expect(plain).toEqual({
      modulesCheck: { checking: false, failed: false, checkedAt: null },
      pluginsCheck: { checking: true, failed: false, checkedAt: null },
      allChecking: false,
    });

    const all = tickets.markChecking('all');
    expect(all.modulesCheck.checking).toBe(true);
    expect(all.allChecking).toBe(true);

    expect(tickets.markChecking('modules').allChecking).toBe(true);
  });

  it('★ allChecking 只由最新那次全量检查的票关掉', () => {
    const tickets = createReadTickets();
    expect(tickets.openCheckAll({ kind: 'data', force: false, scope: 'all' })).toBeUndefined();
    expect(tickets.openCheckAll({ kind: 'check', force: false, scope: 'modules' })).toBeUndefined();

    const first = tickets.openCheckAll({ kind: 'check', force: false, scope: 'all' })!;
    tickets.markChecking('all');
    expect(tickets.checkAllSettled(first)).toBe(true);
    expect(tickets.checkAllSettled(first)).toBe(false);

    tickets.markChecking('all');
    const again = tickets.openCheckAll({ kind: 'check', force: false, scope: 'all' })!;
    const newest = tickets.openCheckAll({ kind: 'check', force: false, scope: 'all' })!;
    expect(again).not.toBe(newest);
    expect(tickets.checkAllSettled(again)).toBe(false);
    expect(tickets.checkAllSettled(newest)).toBe(true);
  });

  it('★ 工作台检查只有最新票能落定', () => {
    const tickets = createReadTickets();
    const first = tickets.openWorkbench();
    const second = tickets.openWorkbench();
    expect(tickets.workbenchSettled(first)).toBe(false);
    expect(tickets.workbenchSettled(second)).toBe(true);
  });
});