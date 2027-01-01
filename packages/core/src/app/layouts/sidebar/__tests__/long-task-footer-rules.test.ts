import { describe, expect, it } from 'vitest';
import type { ShellLongTaskRow } from '@dsh-workbench/shared';
import { footerModelOf, seenDwellOf } from '../footer/long-task-footer';

function row(
  id: string,
  status: ShellLongTaskRow['status'],
  at = '2027-01-01T10:00:00Z',
  seen = false,
): ShellLongTaskRow {
  return {
    unit: 'u',
    id,
    workspace: '/w',
    target: '/t',
    status,
    progress: { done: 0, total: 1 },
    startedAt: '2027-01-01T09:00:00Z',
    at,
    seen,
    stoppable: status === 'running',
    snapshot: {} as ShellLongTaskRow['snapshot'],
  };
}

function manualClock() {
  let next = 1;
  const timers = new Map<number, { run: () => void; ms: number }>();
  return {
    clock: {
      setTimeout: (run: () => void, ms: number) => {
        const id = next++;
        timers.set(id, { run, ms });
        return id;
      },
      clearTimeout: (handle: unknown) => {
        timers.delete(handle as number);
      },
    },
    count: () => timers.size,
    delays: () => [...timers.values()].map((timer) => timer.ms),
    fireAll: () => {
      const entries = [...timers.entries()];
      timers.clear();
      for (const [, timer] of entries) timer.run();
    },
  };
}

describe('footerModelOf', () => {
  it('★ 点态汇总：等人 > 运行中 > 失败 > 完成 > 空闲，只看在跑或未读的行', () => {
    expect(footerModelOf([row('a', 'needs-human'), row('b', 'running')], null).dotState).toBe('warning');
    expect(footerModelOf([row('a', 'running'), row('b', 'failed')], null).dotState).toBe('ongoing');
    expect(footerModelOf([row('a', 'failed'), row('b', 'ok')], null).dotState).toBe('error');
    expect(footerModelOf([row('a', 'ok'), row('b', 'failed', undefined, true)], null).dotState).toBe('done');
    expect(footerModelOf([row('a', 'ok', undefined, true)], null).dotState).toBe('idle');
  });

  it('★ 分组固定顺序、组内排序：等人组按时间正序，其余组按最近时间倒序', () => {
    const model = footerModelOf(
      [
        row('early', 'needs-human', '2027-01-01T09:00:00Z'),
        row('late', 'needs-human', '2027-01-01T11:00:00Z'),
        row('run-old', 'running', '2027-01-01T08:00:00Z'),
        row('run-new', 'running', '2027-01-01T12:00:00Z'),
        row('bad-1', 'failed', '2027-01-01T10:00:00Z'),
        row('bad-2', 'failed', '2027-01-01T13:00:00Z'),
        row('done-1', 'ok', '2027-01-01T07:00:00Z'),
        row('done-2', 'ok', '2027-01-01T14:00:00Z'),
      ],
      null,
    );
    expect(model.grouped.needs.map((r) => r.id)).toEqual(['early', 'late']);
    expect(model.grouped.running.map((r) => r.id)).toEqual(['run-new', 'run-old']);
    expect(model.grouped.problem.map((r) => r.id)).toEqual(['bad-2', 'bad-1']);
    expect(model.grouped.settled.map((r) => r.id)).toEqual(['done-2', 'done-1']);
    expect(model.presentGroups).toEqual(['needs', 'running', 'problem', 'settled']);
    expect(model.showChips).toBe(true);
    expect(model.dominant).toBe('needs');
    expect(model.badgeTone).toBe('warning');
  });

  it('★ 筛选：选中组没有行时回退到全部；选中存在组时只显示该组', () => {
    const rows = [row('a', 'failed'), row('b', 'ok')];
    expect(footerModelOf(rows, 'needs')).toMatchObject({
      activeFilter: null,
      showChips: true,
    });
    expect(footerModelOf(rows, 'problem').activeFilter).toBe('problem');
    expect(footerModelOf(rows, 'problem').visibleGroups).toEqual(['problem']);
    expect(footerModelOf([row('a', 'ok')], null).showChips).toBe(false);
    expect(footerModelOf([row('a', 'failed')], null).badgeTone).toBe('problem');
    expect(footerModelOf([row('a', 'failed')], null).dominant).toBe('problem');
  });
});

describe('seenDwellOf', () => {
  it('★ 菜单打开、行可见且未读且已终结时，停留 1500ms 才标已读', () => {
    const clock = manualClock();
    const seen: string[] = [];
    const dwell = seenDwellOf({ clock: clock.clock, onSeen: (r) => seen.push(r.id) });
    const rows = [row('done', 'ok'), row('live', 'running'), row('read', 'ok', undefined, true)];
    dwell.update(rows);
    dwell.setActive(true);
    dwell.noteVisible('done', true);
    dwell.noteVisible('live', true);
    dwell.noteVisible('read', true);
    expect(clock.delays()).toEqual([1500]);
    expect(seen).toEqual([]);
    clock.fireAll();
    expect(seen).toEqual(['done']);
    dwell.dispose();
  });

  it('★ 离开视口 / 收起菜单 / 销毁都撤掉计时；隐藏期间不标已读', () => {
    const clock = manualClock();
    const seen: string[] = [];
    const dwell = seenDwellOf({ clock: clock.clock, onSeen: (r) => seen.push(r.id) });
    dwell.update([row('a', 'ok')]);
    dwell.setActive(true);
    dwell.noteVisible('a', true);
    expect(clock.count()).toBe(1);
    dwell.noteVisible('a', false);
    expect(clock.count()).toBe(0);
    dwell.noteVisible('a', true);
    dwell.clearVisible();
    expect(clock.count()).toBe(0);
    dwell.noteVisible('a', true);
    dwell.setActive(false);
    expect(clock.count()).toBe(0);
    dwell.noteVisible('a', true);
    expect(clock.count()).toBe(0);
    dwell.dispose();
    dwell.dispose();
    dwell.setActive(true);
    expect(clock.count()).toBe(0);
    expect(seen).toEqual([]);
  });
});
