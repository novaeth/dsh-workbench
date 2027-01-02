import type { DshHostContext, DshSessionController, DshWorkspaceRecord } from '@dsh-workbench/shared/host-internal/dsh';
import { pollUntil, systemTimers, type ClockTimerFns } from '@dsh-workbench/shared/host-internal/runtime';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { WORKSHOP_TITLE } from '@dsh-workbench/shared/contract/protocol/diy';
import { workshopPathOf } from '../diy/diy';
import { LOG_PREFIX } from '@dsh-workbench/shared/host-internal/text';
import { isRecord } from '@dsh-workbench/shared/host-internal/guards';

const RETRY_MS = 250;
const DEADLINE_MS = 15_000;

interface WorkshopRegistry {
  create(path: string, title?: string): Promise<DshWorkspaceRecord>;
}

type WorkshopSessions = Pick<DshSessionController, 'create'>;

export type WorkshopSessionOutcome = 'done' | 'failed' | 'timeout';

export interface WorkshopSessionProblem {
  readonly outcome: Exclude<WorkshopSessionOutcome, 'done'>;
  readonly error: unknown;
}

export interface WorkshopSessionClock {
  readonly timers?: ClockTimerFns | undefined;
  readonly retryMs?: number | undefined;
  readonly deadlineMs?: number | undefined;
}

export interface WorkshopSessionOwner {
  attachRegistry(registry: WorkshopRegistry): void;
  attachSessions(sessions: WorkshopSessions): void;
}

interface SessionAttempt {
  outcome: WorkshopSessionOutcome;
  problem: unknown;
}

function attemptWorkshopSession(
  target: WorkshopSessions,
  record: DshWorkspaceRecord,
  attempt: SessionAttempt,
): Promise<boolean> {
  return target.create({ workspaceId: record.id, agentPreset: DIY_PRESET_ID }).then(
    () => {
      attempt.outcome = 'done';
      return true;
    },
    (error: unknown) => {
      attempt.problem = error;
      if (!presetNotReady(error)) {
        attempt.outcome = 'failed';
        return true;
      }
      return false;
    },
  );
}

function presetNotReady(error: unknown): boolean {
  return (
    isRecord(error) && error['code'] === 'agent-preset/not-found'
  );
}

export function createWorkshopSessionOwner(
  path: string,
  onProblem: (problem: WorkshopSessionProblem) => void,
  clock: WorkshopSessionClock = {},
): WorkshopSessionOwner {
  const timers = clock.timers ?? systemTimers;
  const retryMs = clock.retryMs ?? RETRY_MS;
  const deadlineMs = clock.deadlineMs ?? DEADLINE_MS;
  let registry: WorkshopRegistry | undefined;
  let sessions: WorkshopSessions | undefined;
  let workspace: Promise<DshWorkspaceRecord> | undefined;
  let session: Promise<WorkshopSessionOutcome> | undefined;
  let settled = false;

  const report = (outcome: WorkshopSessionOutcome, error: unknown): void => {
    if (outcome === 'done' || settled) return;
    settled = true;
    onProblem({ outcome, error });
  };

  const workspaceOf = (target: WorkshopRegistry): Promise<DshWorkspaceRecord> => {
    workspace ??= target.create(path, WORKSHOP_TITLE);
    return workspace;
  };

  const createSession = async (
    target: WorkshopSessions,
    record: DshWorkspaceRecord,
  ): Promise<WorkshopSessionOutcome> => {
    const attempt: SessionAttempt = { outcome: 'timeout', problem: undefined };
    await pollUntil(() => attemptWorkshopSession(target, record, attempt), {
      waitMs: deadlineMs,
      pollMs: retryMs,
      now: () => timers.now(),
      timers,
    });
    const result = attempt.outcome;
    if (result !== 'done') report(result, attempt.problem);
    return result;
  };

  const evaluate = (): void => {
    const current = registry;
    if (current === undefined || settled) return;
    const pendingWorkspace = workspaceOf(current);
    if (sessions === undefined) {
      void pendingWorkspace.catch((error: unknown) => {
        report('failed', error);
      });
      return;
    }
    if (session !== undefined) return;
    const target = sessions;
    session = pendingWorkspace
      .then((record) => (record.sessionIds.length > 0 ? 'done' : createSession(target, record)))
      .catch((error: unknown) => {
        report('failed', error);
        return 'failed';
      });
  };

  return {
    attachRegistry(next) {
      registry ??= next;
      evaluate();
    },
    attachSessions(next) {
      sessions ??= next;
      evaluate();
    },
  };
}

function problemText(problem: WorkshopSessionProblem): string {
  const reason = problem.outcome === 'timeout' ? '等待 preset 就绪超时' : '登记异常';
  return `${LOG_PREFIX} 工坊首会话登记失败（${reason}）—— ${String(problem.error)}`;
}

export function registerWorkshopSession(ctx: DshHostContext, clock: WorkshopSessionClock = {}): void {
  const path = workshopPathOf(ctx);
  if (path === null) return;
  const owner = createWorkshopSessionOwner(
    path,
    (problem) => {
      ctx.logger?.warn?.(problemText(problem));
    },
    clock,
  );
  ctx.inject(['workspaceRegistry'], (scoped) => {
    owner.attachRegistry(scoped.get('workspaceRegistry') as WorkshopRegistry);
  });
  ctx.inject(['workspaceRegistry', 'sessionController'], (scoped) => {
    owner.attachRegistry(scoped.get('workspaceRegistry') as WorkshopRegistry);
    owner.attachSessions(scoped.get('sessionController') as WorkshopSessions);
  });
}
