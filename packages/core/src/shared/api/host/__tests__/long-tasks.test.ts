import { describe, expect, it } from 'vitest';
import { shellLongTaskRows } from '../unit/long-tasks';
import { facadeOf, snapshotOf, stageOf } from './long-task-fixtures';

describe('shellLongTaskRows：从阶段树派生列表行', () => {
  it('★★ 状态、当前叶子、进度、等待阶段与 why 都从树里派生', () => {
    const snapshot = snapshotOf({
      status: 'needs-human',
      progress: { done: 1, total: 3 },
      stages: [
        stageOf({ id: 'build', title: '构建', state: 'done', progress: { done: 1, total: 1 } }),
        stageOf({
          id: 'gray',
          title: '灰度',
          state: 'waiting',
          progress: { done: 0, total: 1 },
          resumable: true,
          answerable: true,
          intervention: { title: '确认发布', fields: [{ key: 'who', label: '谁' }] },
        }),
        stageOf({ id: 'notify', title: '通知', state: 'pending', progress: { done: 0, total: 1 } }),
      ],
    });
    const [row] = shellLongTaskRows(new Map([['demo', facadeOf([snapshot], { stoppableOf: () => true })]]));
    expect(row?.unit).toBe('demo');
    expect(row?.status).toBe('needs-human');
    expect(row?.current).toBe('灰度');
    expect(row?.progress).toEqual({ done: 1, total: 3 });
    expect(row?.stageId).toBe('gray');
    expect(row?.intervention?.title).toBe('确认发布');
    expect(row?.resumable).toBe(true);
    expect(row?.answerable).toBe(true);
    expect(row?.stoppable).toBe(true);
    expect(row?.snapshot).toBe(snapshot);
    expect(row?.startedAt).toBe(snapshot.startedAt);
    expect(row?.at).toBe(snapshot.at);
  });

  it('★★ 最深失败 why 与等待优先于它；完成的没有 current', () => {
    const failed = snapshotOf({
      id: 'run-2',
      status: 'failed',
      target: 'failed',
      stages: [
        stageOf({
          id: 'ship',
          title: '发布',
          state: 'failed',
          why: 'boom',
          progress: { done: 0, total: 1 },
        }),
      ],
    });
    const done = snapshotOf({ id: 'run-3', status: 'ok', target: 'done', stages: [stageOf({ id: 'a', title: 'A', state: 'done' })] });
    const rows = shellLongTaskRows(new Map([['demo', facadeOf([failed, done])]]));
    expect(rows.find((row) => row.id === 'run-2')?.why).toBe('boom');
    expect(rows.find((row) => row.id === 'run-2')?.current).toBe('发布');
    expect(rows.find((row) => row.id === 'run-3')?.current).toBeUndefined();
  });

  it('★★ 同 unit/workspace/target 只留活的或最新的一趟', () => {
    const live = snapshotOf({ id: 'live', status: 'running', startedAt: '2026-12-01T02:00:00.000Z' });
    const newer = snapshotOf({ id: 'newer', status: 'ok', startedAt: '2026-12-01T02:05:00.000Z' });
    const rows = shellLongTaskRows(new Map([['demo', facadeOf([newer, live])]]));
    expect(rows.map((row) => row.id)).toEqual(['live']);
  });
});
