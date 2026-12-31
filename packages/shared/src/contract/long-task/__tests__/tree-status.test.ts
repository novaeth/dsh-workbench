import { describe, expect, it } from 'vitest';
import { longTaskCurrentStage } from '../row.js';
import { longTaskIsLive, longTaskSettledOf, longTaskWaitingOf } from '../tree.js';
import type { LongTaskSnapshot, LongTaskStage, LongTaskTreeStatus } from '../tree.js';

const ALL_STATUSES: readonly LongTaskTreeStatus[] = [
  'running',
  'stopping',
  'needs-human',
  'stopped',
  'ok',
  'failed',
];

const stage = (
  id: string,
  state: LongTaskStage['state'],
  children: readonly LongTaskStage[] = [],
): LongTaskStage => ({
  id,
  title: id,
  state,
  attempt: 0,
  progress: { done: 0, total: 0 },
  events: [],
  artifacts: [],
  links: [],
  children,
});

const snapshotOf = (status: LongTaskTreeStatus, stages: readonly LongTaskStage[]): LongTaskSnapshot => ({
  id: 'run-1',
  key: 'key-1',
  workspace: '/w',
  target: 'unit:x',
  status,
  progress: { done: 0, total: 0 },
  stages,
  startedAt: '2026-12-31T00:00:00.000Z',
  at: '2026-12-31T00:00:00.000Z',
  seen: false,
});

describe('长任务状态语义只在 contract/long-task', () => {
  it('★ 六种整趟状态穷举：存活 / 等人 / 已了结 三张表各一格', () => {
    expect(ALL_STATUSES.map((status) => [status, longTaskIsLive(status), longTaskWaitingOf(status), longTaskSettledOf(status)])).toEqual([
      ['running', true, false, false],
      ['stopping', true, false, false],
      ['needs-human', true, true, false],
      ['stopped', false, false, true],
      ['ok', false, false, true],
      ['failed', false, false, true],
    ]);
  });

  it('★ 当前一步只有 longTaskCurrentStage 一个答案：running 压过更深的 waiting', () => {
    const snapshot = snapshotOf('running', [stage('parent', 'running', [stage('child', 'waiting')])]);
    expect(longTaskCurrentStage(snapshot)?.id).toBe('parent');
  });
});
