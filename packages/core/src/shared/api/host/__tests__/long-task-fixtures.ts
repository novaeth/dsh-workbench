import type { LongTaskSnapshot, LongTaskStage } from '@dsh-workbench/shared/host-internal/longtask';
import type { LongTaskTreeRuns } from '@dsh-workbench/shared/host-internal/unit';

export function stageOf(over: Partial<LongTaskStage> & Pick<LongTaskStage, 'id' | 'title'>): LongTaskStage {
  return {
    state: 'pending',
    attempt: 1,
    progress: { done: 0, total: 1 },
    events: [],
    artifacts: [],
    links: [],
    children: [],
    ...over,
  };
}

export function snapshotOf(over: Partial<LongTaskSnapshot> = {}): LongTaskSnapshot {
  return {
    id: 'run-1',
    key: 'release',
    workspace: '/w/a',
    target: 'release',
    status: 'running',
    progress: { done: 0, total: 2 },
    stages: [
      stageOf({ id: 'build', title: '构建', state: 'done', progress: { done: 1, total: 1 } }),
      stageOf({ id: 'ship', title: '发布', state: 'running' }),
    ],
    startedAt: '2026-12-01T02:00:00.000Z',
    at: '2026-12-01T02:10:00.000Z',
    seen: false,
    ...over,
  };
}

export function facadeOf(
  snapshots: readonly LongTaskSnapshot[],
  over: Partial<LongTaskTreeRuns> = {},
): LongTaskTreeRuns {
  return {
    recent: () => snapshots,
    current: (workspace) => snapshots.filter((snapshot) => snapshot.workspace === workspace),
    snapshot: (id) => snapshots.find((snapshot) => snapshot.id === id) ?? null,
    stop: () => false,
    seen: () => false,
    recheck: () => false,
    answer: () => false,
    stoppableOf: () => false,
    ...over,
  };
}
