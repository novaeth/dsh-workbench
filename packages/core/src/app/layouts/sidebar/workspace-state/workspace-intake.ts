import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionStatusSnapshot, SessionsSnapshot, WorkspaceView, WorkspaceSnapshot } from '@dsh-workbench/shared';
import { UNGROUPED_GROUP_ID, attentionSessionIdOf, currentSessionId, sessionRows, type LongTaskPresence } from '@/modules/sessions';

export interface WorkspaceIntakeInput {
  readonly items: WorkspaceSnapshot['items'];
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly longTasks: LongTaskPresence;
  readonly ungroupedWorkspace: WorkspaceView;
  readonly closeSearch: () => void;
  readonly createWorkspace: (path: string) => Promise<{ workspaceId?: string } | undefined>;
  readonly pickDirectory: () => Promise<string | null>;
  readonly openSession: (sessionId: string) => void;
  readonly startSession: (workspaceId?: string) => void;
}

export interface WorkspaceIntakeSnapshot {
  readonly stage: 'idle' | 'picking' | 'creating';
  readonly createFailed: boolean;
}

export interface WorkspaceIntake {
  getSnapshot(): WorkspaceIntakeSnapshot;
  subscribe(listener: () => void): () => void;
  pickProject(workspaceId: string): void;
  adoptWorkspace(path: string): Promise<boolean>;
  addProject(): void;
  dispose(): void;
}

function firstSessionIdOf(
  workspace: WorkspaceView | null,
  sessions: SessionsSnapshot,
  archivedIds: ReadonlySet<string>,
): string | null {
  if (workspace === null) return null;
  const current = currentSessionId(sessions, false);
  return sessionRows(workspace.sessionIds, sessions, archivedIds, current)[0]?.id ?? null;
}

export function createWorkspaceIntake(read: () => WorkspaceIntakeInput): WorkspaceIntake {
  let snapshot: WorkspaceIntakeSnapshot = { stage: 'idle', createFailed: false };
  let operation = 0;
  let disposed = false;
  const listeners = new Set<() => void>();

  const publish = (next: WorkspaceIntakeSnapshot): void => {
    if (disposed) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  const current = (token: number): boolean => !disposed && token === operation;
  const begin = (stage: WorkspaceIntakeSnapshot['stage']): number | null => {
    if (disposed || snapshot.stage !== 'idle') return null;
    operation += 1;
    publish({ stage, createFailed: false });
    return operation;
  };

  const pickProject = (workspaceId: string): void => {
    if (disposed) return;
    const input = read();
    input.closeSearch();
    if (workspaceId === UNGROUPED_GROUP_ID) {
      const picked = attentionSessionIdOf({
        workspace: input.ungroupedWorkspace,
        sessions: input.sessions,
        statusById: input.statusById,
        archivedIds: input.archivedIds,
        longTasks: input.longTasks,
      }) ?? firstSessionIdOf(input.ungroupedWorkspace, input.sessions, input.archivedIds);
      if (picked !== null) input.openSession(picked);
      return;
    }
    const target = input.items.find((item) => item.workspaceId === workspaceId) ?? null;
    const picked = attentionSessionIdOf({
      workspace: target,
      sessions: input.sessions,
      statusById: input.statusById,
      archivedIds: input.archivedIds,
      longTasks: input.longTasks,
    }) ?? firstSessionIdOf(target, input.sessions, input.archivedIds);
    if (picked === null) input.startSession(workspaceId);
    else input.openSession(picked);
  };

  const createAt = async (token: number, path: string, onCreated: (workspaceId: string) => void): Promise<boolean> => {
    if (!current(token)) return false;
    publish({ stage: 'creating', createFailed: false });
    try {
      const view = await read().createWorkspace(path);
      if (!current(token)) return false;
      if (view?.workspaceId === undefined) {
        publish({ stage: 'creating', createFailed: true });
        return false;
      }
      onCreated(view.workspaceId);
      return true;
    } catch (error) {
      console.warn('[dsh-workbench] 工作区添加失败', error);
      if (current(token)) publish({ stage: 'creating', createFailed: true });
      return false;
    } finally {
      if (current(token)) publish({ stage: 'idle', createFailed: snapshot.createFailed });
    }
  };

  const pickAndAdd = async (token: number): Promise<void> => {
    try {
      const path = await read().pickDirectory();
      if (!current(token)) return;
      if (path === null || path === '') {
        publish({ stage: 'idle', createFailed: false });
        return;
      }
      await createAt(token, path, pickProject);
    } catch (error) {
      console.warn('[dsh-workbench] 目录选择失败', error);
      if (current(token)) publish({ stage: 'idle', createFailed: false });
    }
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pickProject,
    adoptWorkspace(path) {
      if (path === '') return Promise.resolve(false);
      const token = begin('creating');
      if (token === null) return Promise.resolve(false);
      return createAt(token, path, (workspaceId) => read().startSession(workspaceId));
    },
    addProject() {
      const token = begin('picking');
      if (token !== null) void pickAndAdd(token);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      operation += 1;
      listeners.clear();
    },
  };
}

export function useWorkspaceIntake(input: WorkspaceIntakeInput) {
  const [runtime] = useState(() => {
    let current = input;
    return {
      intake: createWorkspaceIntake(() => current),
      update(next: WorkspaceIntakeInput) {
        current = next;
      },
    };
  });
  const intake = runtime.intake;
  useEffect(() => {
    runtime.update(input);
  }, [runtime, input]);
  useEffect(() => () => intake.dispose(), [intake]);
  const snapshot = useSyncExternalStore(intake.subscribe, intake.getSnapshot, intake.getSnapshot);
  return {
    creating: snapshot.stage === 'creating',
    busy: snapshot.stage !== 'idle',
    createFailed: snapshot.createFailed,
    pickProject: intake.pickProject,
    adoptWorkspace: intake.adoptWorkspace,
    addProject: intake.addProject,
  };
}
