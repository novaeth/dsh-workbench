import { describe, expect, it } from 'vitest';
import type {
  LongTaskProgress,
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageState,
} from '../long-task/tree.js';
import { longTaskSegmentsOf } from '../long-task/tree.js';

const progressOf = (state: LongTaskStageState): LongTaskProgress => ({
  done: state === 'done' || state === 'skipped' ? 1 : 0,
  total: 1,
});

const leaf = (id: string, state: LongTaskStageState): LongTaskStage => ({
  id,
  title: `步骤 ${id}`,
  state,
  attempt: 1,
  progress: progressOf(state),
  events: [],
  artifacts: [],
  links: [],
  children: [],
});

const group = (id: string, state: LongTaskStageState, children: readonly LongTaskStage[]): LongTaskStage => ({
  ...leaf(id, state),
  progress: {
    done: children.reduce((sum, child) => sum + child.progress.done, 0),
    total: children.reduce((sum, child) => sum + child.progress.total, 0),
  },
  children,
});

const snapshot: LongTaskSnapshot = {
  id: 'run-1',
  key: 'demo',
  workspace: '/w',
  target: 'demo',
  status: 'running',
  progress: { done: 2, total: 4 },
  stages: [
    group('prep', 'done', [leaf('a', 'done'), leaf('b', 'skipped')]),
    leaf('c', 'running'),
    group('release', 'pending', [leaf('d', 'pending')]),
  ],
  startedAt: '2026-12-02T00:00:00.000Z',
  at: '2026-12-02T00:00:01.000Z',
  seen: false,
};

describe('长任务进度段：深度优先拍平叶子阶段', () => {
  it('★★ 段数与 progress.total 相等，顺序按树的深度优先', () => {
    const segments = longTaskSegmentsOf(snapshot);

    expect(segments).toHaveLength(snapshot.progress.total);
    expect(segments.map((one) => one.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(segments.map((one) => one.state)).toEqual(['done', 'skipped', 'running', 'pending']);
    expect(segments.map((one) => one.title)).toEqual([
      '步骤 a',
      '步骤 b',
      '步骤 c',
      '步骤 d',
    ]);
  });

  it('★ 组节点自己不占一段，子阶段按顺序接上', () => {
    const segments = longTaskSegmentsOf(snapshot);

    expect(segments.some((one) => one.id === 'prep')).toBe(false);
    expect(segments.some((one) => one.id === 'release')).toBe(false);
  });
});
