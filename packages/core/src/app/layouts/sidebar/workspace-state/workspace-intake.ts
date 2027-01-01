import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionStatusSnapshot, SessionsSnapshot, WorkspaceView, WorkspaceSnapshot } from '@dsh-workbench/shared';
import { UNGROUPED_GROUP_ID, attentionSessionIdOf, currentSessionId, sessionRows, type LongTaskPresence } from '@/modules/sessions';
import { createLifetime, createListeners, type LifetimeTicket } from '@/kernel/client/store-kit';
import { logLineOf } from '@dsh-workbench/shared';

export interface WorkspaceIntakeInput {
  readonly items: WorkspaceSnapshot['items'];
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly engaged?: ReadonlySet<string> | undefined;
  readonly longTasks: LongTaskPresence;
  readonly ungroupedWorkspace: WorkspaceView;
  readonly closeSearch: () => void;
  readonly createWorkspace: WorkspaceCreate;
  readonly pickDirectory: () => Promise<string | null>;
  readonly openSession: (sessionId: string) => void;
  readonly startSession: (workspaceId?: string) => void;
}

export type WorkspaceCreate = (
  path: string,
  options?: { readonly acceptInstallationDirectory?: boolean },
) => Promise<{ workspaceId?: string } | undefined>;

export interface WorkspaceIntakeSnapshot {
  readonly stage: 'idle' | 'picking' | 'creating';
  readonly createFailed: boolean;
  readonly installationPrompt: string | null;
}

export interface WorkspaceIntake {
  getSnapshot(): WorkspaceIntakeSnapshot;
  subscribe(listener: () => void): () => void;
  pickProject(workspaceId: string): void;
  adoptWorkspace(path: string): Promise<boolean>;
  addProject(): void;
  acceptInstallationDirectory(): void;
  chooseAnotherDirectory(): void;
  cancelInstallationDirectory(): void;
  dispose(): void;
}

function isInstallationDirectoryFailure(error: unknown): boolean {
  if (!(error instanceof Error) || error.name !== 'WorkspaceCreateError') return false;
  const rpcError = (error as Error & { rpcError?: { code?: unknown } }).rpcError;
  return rpcError?.code === 'workspace/installation-directory';
}

function firstSessionIdOf(
  workspace: WorkspaceView | null,
  sessions: SessionsSnapshot,
  archivedIds: ReadonlySet<string>,
  engaged?: ReadonlySet<string>,
): string | null {
  if (workspace === null) return null;
  const current = currentSessionId(sessions, false);
  return sessionRows(workspace.sessionIds, sessions, archivedIds, current, engaged)[0]?.id ?? null;
}

export function createWorkspaceIntake(read: () => WorkspaceIntakeInput): WorkspaceIntake {
  let snapshot: WorkspaceIntakeSnapshot = { stage: 'idle', createFailed: false, installationPrompt: null };
  const lifetime = createLifetime();
  let promptDecision: ((decision: 'accept' | 'choose-again' | 'cancel') => void) | null = null;
  const listeners = createListeners();

  const publish = (next: WorkspaceIntakeSnapshot): void => {
    if (lifetime.disposed) return;
    snapshot = next;
    listeners.notify();
  };
  const current = (ticket: LifetimeTicket): boolean => ticket.current();
  const begin = (stage: WorkspaceIntakeSnapshot['stage']): LifetimeTicket | null => {
    if (lifetime.disposed || snapshot.stage !== 'idle') return null;
    const ticket = lifetime.latest();
    publish({ stage, createFailed: false, installationPrompt: null });
    return ticket;
  };

  const pickProject = (workspaceId: string): void => {
    if (lifetime.disposed) return;
    const input = read();
    input.closeSearch();
    if (workspaceId === UNGROUPED_GROUP_ID) {
      const picked = attentionSessionIdOf({
        workspace: input.ungroupedWorkspace,
        sessions: input.sessions,
        statusById: input.statusById,
        archivedIds: input.archivedIds,
        longTasks: input.longTasks,
      }) ?? firstSessionIdOf(input.ungroupedWorkspace, input.sessions, input.archivedIds, input.engaged);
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
    }) ?? firstSessionIdOf(target, input.sessions, input.archivedIds, input.engaged);
    if (picked === null) input.startSession(workspaceId);
    else input.openSession(picked);
  };

  const createAt = async (
    token: LifetimeTicket,
    path: string,
    onCreated: (workspaceId: string) => void,
    accepted = false,
  ): Promise<boolean> => {
    if (!current(token)) return false;
    publish({ stage: 'creating', createFailed: false, installationPrompt: null });
    try {
      const view = await read().createWorkspace(
        path,
        accepted ? { acceptInstallationDirectory: true } : undefined,
      );
      if (!current(token)) return false;
      if (view?.workspaceId === undefined) {
        publish({ stage: 'creating', createFailed: true, installationPrompt: null });
        return false;
      }
      onCreated(view.workspaceId);
      return true;
    } catch (error) {
      if (current(token) && isInstallationDirectoryFailure(error)) {
        publish({ stage: 'creating', createFailed: false, installationPrompt: path });
        const decision = await new Promise<'accept' | 'choose-again' | 'cancel'>((resolve) => {
          promptDecision = resolve;
        });
        if (!current(token)) return false;
        promptDecision = null;
        publish({ stage: 'creating', createFailed: false, installationPrompt: null });
        if (decision === 'accept') return await createAt(token, path, onCreated, true);
        if (decision === 'choose-again') {
          publish({ stage: 'picking', createFailed: false, installationPrompt: null });
          return await pickAndCreate(token, onCreated);
        }
        publish({ stage: 'idle', createFailed: false, installationPrompt: null });
        return false;
      }
      console.warn(logLineOf('工作区添加失败'), error);
      if (current(token)) publish({ stage: 'creating', createFailed: true, installationPrompt: null });
      return false;
    } finally {
      if (current(token)) publish({ stage: 'idle', createFailed: snapshot.createFailed, installationPrompt: null });
    }
  };

  const pickAndCreate = async (token: LifetimeTicket, onCreated: (workspaceId: string) => void): Promise<boolean> => {
    try {
      if (!current(token)) return false;
      const path = await read().pickDirectory();
      if (!current(token)) return false;
      if (path === null || path === '') {
        publish({ stage: 'idle', createFailed: false, installationPrompt: null });
        return false;
      }
      return await createAt(token, path, onCreated);
    } catch (error) {
      console.warn(logLineOf('目录选择失败'), error);
      if (current(token)) publish({ stage: 'idle', createFailed: false, installationPrompt: null });
      return false;
    }
  };

  lifetime.onDispose(() => {
    promptDecision?.('cancel');
    promptDecision = null;
    listeners.clear();
  });

  return {
    getSnapshot: () => snapshot,
    subscribe: listeners.subscribe,
    pickProject,
    adoptWorkspace(path) {
      if (path === '') return Promise.resolve(false);
      const token = begin('creating');
      if (token === null) return Promise.resolve(false);
      return createAt(token, path, (workspaceId) => read().startSession(workspaceId));
    },
    addProject() {
      const token = begin('picking');
      if (token !== null) void pickAndCreate(token, pickProject);
    },
    acceptInstallationDirectory() {
      promptDecision?.('accept');
    },
    chooseAnotherDirectory() {
      promptDecision?.('choose-again');
    },
    cancelInstallationDirectory() {
      promptDecision?.('cancel');
    },
    dispose() {
      lifetime.dispose();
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
    installationPrompt: snapshot.installationPrompt,
    pickProject: intake.pickProject,
    adoptWorkspace: intake.adoptWorkspace,
    addProject: intake.addProject,
    acceptInstallationDirectory: intake.acceptInstallationDirectory,
    chooseAnotherDirectory: intake.chooseAnotherDirectory,
    cancelInstallationDirectory: intake.cancelInstallationDirectory,
  };
}
