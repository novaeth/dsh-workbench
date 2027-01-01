import { apiGet, logLineOf } from '@dsh-workbench/shared';
import type { DshObservable, EnvironmentView, WorkspaceSnapshot } from '@dsh-workbench/shared';
import { WORKSPACE_FOLDERS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workspace-folders';
import type { WorkspaceFolderPathsPayload } from '@dsh-workbench/shared/contract/protocol/workspace-folders';
import { createLifetime, createListeners } from '@/kernel/client/store-kit';

export interface WorkspaceSnapshotSource {
  readonly workspaces: DshObservable<WorkspaceSnapshot>;
  readonly environments: DshObservable<readonly EnvironmentView[]>;
}

export interface WorkspaceSnapshotAdapter extends WorkspaceSnapshotSource {
  dispose(): void;
}

export interface WorkspaceSnapshotAdapterOptions extends WorkspaceSnapshotSource {
  readonly read?: (() => Promise<WorkspaceFolderPathsPayload | null | undefined>) | undefined;
}

function warnReadFailure(error: unknown): void {
  console.warn(logLineOf('读取工作区文件夹失败，界面继续用官方路径'), error);
}

async function readWorkspaceFolderPaths(): Promise<WorkspaceFolderPathsPayload | undefined> {
  try {
    const answer = await apiGet<WorkspaceFolderPathsPayload>(WORKSPACE_FOLDERS_ROUTE);
    if (!answer.ok) return undefined;
    return answer;
  } catch (error) {
    warnReadFailure(error);
    return undefined;
  }
}

function adaptWorkspaces(
  workspaces: WorkspaceSnapshot,
  canonical: ReadonlyMap<string, readonly string[]>,
): WorkspaceSnapshot {
  if (canonical.size === 0) return workspaces;
  let changed = false;
  const items = workspaces.items.map((workspace) => {
    const folders = canonical.get(workspace.defaultEnvironmentId);
    const path = folders?.[0];
    if (path === undefined || path === workspace.path) return workspace;
    changed = true;
    return { ...workspace, path };
  });
  return changed ? { ...workspaces, items } : workspaces;
}

function adaptEnvironments(
  environments: readonly EnvironmentView[],
  canonical: ReadonlyMap<string, readonly string[]>,
): readonly EnvironmentView[] {
  if (canonical.size === 0) return environments;
  let changed = false;
  const next = environments.map((environment) => {
    const folders = canonical.get(environment.environmentId);
    if (folders === undefined || folders.length === 0) return environment;
    const dirs = environment.resources
      .filter((resource) => resource.kind === 'dir')
      .map((resource) => resource.path);
    if (dirs.length === folders.length && dirs.every((path, at) => path === folders[at])) return environment;
    changed = true;
    return {
      ...environment,
      resources: [
        ...folders.map((path) => ({ kind: 'dir' as const, path })),
        ...environment.resources.filter((resource) => resource.kind !== 'dir'),
      ],
    };
  });
  return changed ? next : environments;
}

function foldersSignatureOf(
  workspaces: WorkspaceSnapshot,
  environments: readonly EnvironmentView[],
): string {
  return JSON.stringify([
    workspaces.items.map((workspace) => [workspace.workspaceId, workspace.defaultEnvironmentId]),
    environments.map((environment) => [
      environment.environmentId,
      environment.resources.map((resource) => [resource.kind, resource.path]),
    ]),
  ]);
}

export function createWorkspaceSnapshotAdapter(options: WorkspaceSnapshotAdapterOptions): WorkspaceSnapshotAdapter {
  const read = options.read ?? readWorkspaceFolderPaths;
  const workspaceListeners = createListeners();
  const environmentListeners = createListeners();
  let canonical: ReadonlyMap<string, readonly string[]> = new Map();
  let adaptedWorkspaces = adaptWorkspaces(options.workspaces.getSnapshot(), canonical);
  let adaptedEnvironments = adaptEnvironments(options.environments.getSnapshot(), canonical);
  let lastSignature: string | null = null;
  const lifetime = createLifetime();

  const refreshOutputs = (): void => {
    const nextWorkspaces = adaptWorkspaces(options.workspaces.getSnapshot(), canonical);
    const nextEnvironments = adaptEnvironments(options.environments.getSnapshot(), canonical);
    if (nextWorkspaces !== adaptedWorkspaces) {
      adaptedWorkspaces = nextWorkspaces;
      workspaceListeners.notify();
    }
    if (nextEnvironments !== adaptedEnvironments) {
      adaptedEnvironments = nextEnvironments;
      environmentListeners.notify();
    }
  };

  const synchronize = (): void => {
    if (lifetime.disposed) return;
    const workspaces = options.workspaces.getSnapshot();
    const environments = options.environments.getSnapshot();
    const signature = foldersSignatureOf(workspaces, environments);
    if (signature !== lastSignature) {
      lastSignature = signature;
      canonical = new Map();
      const token = lifetime.latest();
      void (async () => {
        let payload: WorkspaceFolderPathsPayload | null | undefined;
        try {
          payload = await read();
        } catch (error) {
          warnReadFailure(error);
          payload = undefined;
        }
        if (!token.current()) return;
        canonical = new Map(
          (payload?.environments ?? [])
            .filter((entry) => entry.folders.length > 0)
            .map((entry) => [entry.environmentId, entry.folders]),
        );
        refreshOutputs();
      })();
    }
    refreshOutputs();
  };

  const offWorkspaces = options.workspaces.subscribe?.(synchronize);
  const offEnvironments = options.environments.subscribe?.(synchronize);
  synchronize();

  const workspaces: DshObservable<WorkspaceSnapshot> = {
    getSnapshot: () => adaptedWorkspaces,
    subscribe: workspaceListeners.subscribe,
  };
  const environments: DshObservable<readonly EnvironmentView[]> = {
    getSnapshot: () => adaptedEnvironments,
    subscribe: environmentListeners.subscribe,
  };

  lifetime.onDispose(() => {
    offWorkspaces?.();
    offEnvironments?.();
    workspaceListeners.clear();
    environmentListeners.clear();
  });

  return {
    workspaces,
    environments,
    dispose() {
      lifetime.dispose();
    },
  };
}
