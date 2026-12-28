import { describe, expect, it, vi } from 'vitest';
import type { DshClientContext, EnvironmentView, WorkspaceView } from '@dsh-workbench/shared';
import type { WorkspaceSnapshotSource } from '@/shared/api/workspace-snapshot';
import { longTaskWorkspaceOpener } from '../workspace-state/long-task-workspace';

const main: WorkspaceView = {
  workspaceId: 'w1',
  defaultEnvironmentId: 'env-1',
  path: '/tmp/main',
  title: 'MAIN',
  sessionIds: ['s-old', 's-new'],
  createdAt: 1,
  updatedAt: 2,
};
const other: WorkspaceView = { ...main, workspaceId: 'w2', path: '/tmp/other-main', sessionIds: ['s-other'] };
const environments: EnvironmentView[] = [
  {
    environmentId: 'env-1',
    resources: [{ kind: 'dir', path: '/tmp/main' }, { kind: 'dir', path: '/tmp/extra' }],
    createdAt: '',
    updatedAt: '',
  },
  {
    environmentId: 'env-2',
    resources: [{ kind: 'dir', path: '/tmp/other-main' }],
    createdAt: '',
    updatedAt: '',
  },
  {
    environmentId: 'env-outer',
    resources: [{ kind: 'dir', path: '/tmp' }],
    createdAt: '',
    updatedAt: '',
  },
];

function fixture(items: WorkspaceView[] = [main, other], snapshots?: WorkspaceSnapshotSource) {
  const openWorkspace = vi.fn();
  const ctx = {
    workspaces: {
      list: { getSnapshot: () => ({ items }) },
      environments: { getSnapshot: () => environments },
    },
    uiWorkspace: { openWorkspace },
  } as unknown as DshClientContext;
  return { openWorkspace, open: longTaskWorkspaceOpener(ctx, snapshots) };
}

describe('长任务工作区跳转', () => {
  it('有会话信息时先按会话归属打开', () => {
    const { open, openWorkspace } = fixture();
    open('/tmp/other-main', 's-new');
    expect(openWorkspace).toHaveBeenCalledWith('w1');
  });

  it('没有会话信息时识别次要文件夹', () => {
    const { open, openWorkspace } = fixture();
    open('/tmp/extra');
    expect(openWorkspace).toHaveBeenCalledWith('w1');
  });

  it('次要文件夹的子目录也归属同一工作区', () => {
    const { open, openWorkspace } = fixture();
    open('/tmp/extra/packages/web');
    expect(openWorkspace).toHaveBeenCalledWith('w1');
  });

  it('精确匹配优先于外层目录包含', () => {
    const outer: WorkspaceView = { ...main, workspaceId: 'w-outer', defaultEnvironmentId: 'env-outer', path: '/tmp' };
    const { open, openWorkspace } = fixture([outer, main]);
    open('/tmp/extra');
    expect(openWorkspace).toHaveBeenCalledWith('w1');
  });

  it('没有匹配时不猜测目标', () => {
    const { open, openWorkspace } = fixture();
    open('/tmp/none');
    expect(openWorkspace).not.toHaveBeenCalled();
  });

  it('传进来的规范化快照来源优先于官方 ctx 快照', () => {
    const canonical = '/real/extra';
    const snapshots: WorkspaceSnapshotSource = {
      workspaces: {
        getSnapshot: () => ({
          items: [{ ...main, path: '/real/main' }, { ...other, path: '/real/other-main' }],
          archivedSessionIds: [],
          pinnedSessionIds: [],
        }),
        subscribe: () => () => undefined,
      },
      environments: {
        getSnapshot: () => [
          {
            environmentId: 'env-1',
            resources: [{ kind: 'dir', path: '/real/main' }, { kind: 'dir', path: canonical }],
            createdAt: '',
            updatedAt: '',
          },
        ],
        subscribe: () => () => undefined,
      },
    };
    const { open, openWorkspace } = fixture([main, other], snapshots);

    open(`${canonical}/packages/web`);

    expect(openWorkspace).toHaveBeenCalledWith('w1');
  });
});
