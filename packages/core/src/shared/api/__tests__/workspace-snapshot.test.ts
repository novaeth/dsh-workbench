import { describe, expect, it, vi } from 'vitest';
import type { EnvironmentView, SessionId, WorkspaceSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import type { WorkspaceFolderPathsPayload } from '@dsh-workbench/shared/contract/protocol/workspace-folders';
import { createWorkspaceSnapshotAdapter } from '../workspace-snapshot';

function observableOf<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: T): void {
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function workspace(patch: Partial<WorkspaceView> = {}): WorkspaceView {
  return {
    workspaceId: 'w1',
    defaultEnvironmentId: 'env-1',
    path: '/link/main',
    title: '工坊',
    sessionIds: ['s1' as SessionId],
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

function environment(patch: Partial<EnvironmentView> = {}): EnvironmentView {
  return {
    environmentId: 'env-1',
    resources: [
      { kind: 'dir', path: '/link/main' },
      { kind: 'dir', path: '/link/extra' },
    ],
    createdAt: '',
    updatedAt: '',
    ...patch,
  };
}

function snapshot(items: readonly WorkspaceView[] = [workspace()]): WorkspaceSnapshot {
  return {
    items,
    archivedSessionIds: ['a' as SessionId],
    pinnedSessionIds: ['p' as SessionId],
    phase: 'ready',
  };
}

describe('createWorkspaceSnapshotAdapter', () => {
  it('把宿主规范化后的文件夹合进工作区与环境快照，并通知订阅者', async () => {
    const read = vi.fn(
      async (): Promise<WorkspaceFolderPathsPayload> => ({
        ok: true,
        environments: [{ environmentId: 'env-1', folders: ['/real/main', '/real/extra'] }],
      }),
    );
    const workspaces = observableOf(snapshot());
    const environments = observableOf([environment()]);
    const adapter = createWorkspaceSnapshotAdapter({ workspaces, environments, read });
    const seen: string[] = [];
    const off = adapter.workspaces.subscribe(() => {
      seen.push(adapter.workspaces.getSnapshot().items[0]?.path ?? '');
    });

    expect(adapter.workspaces.getSnapshot()).toBe(workspaces.getSnapshot());
    await settle();

    expect(read).toHaveBeenCalledTimes(1);
    expect(adapter.workspaces.getSnapshot().items[0]?.path).toBe('/real/main');
    expect(adapter.workspaces.getSnapshot().archivedSessionIds).toEqual(['a']);
    expect(adapter.environments.getSnapshot()[0]?.resources.map((resource) => resource.path)).toEqual([
      '/real/main',
      '/real/extra',
    ]);
    expect(seen.at(-1)).toBe('/real/main');
    off();
    adapter.dispose();
  });

  it('读取失败或载荷缺失时保持官方快照', async () => {
    const failing = vi.fn(async (): Promise<WorkspaceFolderPathsPayload | undefined> => {
      throw new Error('host down');
    });
    const missing = vi.fn(async (): Promise<WorkspaceFolderPathsPayload | undefined> => undefined);
    for (const read of [failing, missing]) {
      const source = snapshot();
      const sourceEnvironments = [environment()];
      const workspaces = observableOf(source);
      const environments = observableOf(sourceEnvironments);
      const adapter = createWorkspaceSnapshotAdapter({ workspaces, environments, read });

      await settle();

      expect(adapter.workspaces.getSnapshot()).toBe(source);
      expect(adapter.environments.getSnapshot()).toBe(sourceEnvironments);
      adapter.dispose();
    }
  });

  it('只在文件夹输入变化时重读；标题变化不重读且仍用已拿到的规范化路径', async () => {
    const read = vi.fn(
      async (): Promise<WorkspaceFolderPathsPayload> => ({
        ok: true,
        environments: [{ environmentId: 'env-1', folders: ['/real/main'] }],
      }),
    );
    const workspaces = observableOf(snapshot());
    const environments = observableOf([environment()]);
    const adapter = createWorkspaceSnapshotAdapter({ workspaces, environments, read });
    await settle();
    expect(read).toHaveBeenCalledTimes(1);

    workspaces.set(snapshot([workspace({ title: '新标题' })]));
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    expect(adapter.workspaces.getSnapshot().items[0]?.title).toBe('新标题');
    expect(adapter.workspaces.getSnapshot().items[0]?.path).toBe('/real/main');

    environments.set([environment({ resources: [{ kind: 'dir', path: '/link/main' }] })]);
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    adapter.dispose();
  });

  it('卸载后取消订阅，晚到的读取结果不再改快照', async () => {
    let resolveRead: ((payload: WorkspaceFolderPathsPayload) => void) | undefined;
    const read = vi.fn(
      () =>
        new Promise<WorkspaceFolderPathsPayload>((resolve) => {
          resolveRead = resolve;
        }),
    );
    const source = snapshot();
    const workspaces = observableOf(source);
    const environments = observableOf([environment()]);
    const adapter = createWorkspaceSnapshotAdapter({ workspaces, environments, read });

    expect(read).toHaveBeenCalledTimes(1);
    adapter.dispose();
    resolveRead?.({ ok: true, environments: [{ environmentId: 'env-1', folders: ['/real/main'] }] });
    await settle();
    expect(adapter.workspaces.getSnapshot()).toBe(source);

    workspaces.set(snapshot([workspace({ title: '卸载后' })]));
    expect(read).toHaveBeenCalledTimes(1);
  });
});
