import { epochOf } from '@dsh-workbench/shared/lib/time';
import type { SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { sessionAdmittedOf } from './session-admission';

export interface WorkspaceActivityInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
}

export interface WorkspaceSortRecencyInput {
  readonly items: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
}

function stampOf(value: number | string): number {
  const parsed = typeof value === 'number' ? value : epochOf(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function recentlyActiveWorkspaceOf(input: WorkspaceActivityInput): WorkspaceView | null {
  let selected: WorkspaceView | null = null;
  let selectedTime = Number.NEGATIVE_INFINITY;
  for (const workspace of input.workspaces) {
    let latest = Number.NEGATIVE_INFINITY;
    for (const sessionId of workspace.sessionIds) {
      const session = input.sessions.byId[sessionId];
      if (session !== undefined) latest = Math.max(latest, session.updatedAt);
    }
    if (latest === Number.NEGATIVE_INFINITY) latest = stampOf(workspace.createdAt);
    if (selected === null || latest > selectedTime) {
      selected = workspace;
      selectedTime = latest;
    }
  }
  return selected;
}

function safeStampOf(value: number | string): number {
  const at = stampOf(value);
  return Number.isFinite(at) ? at : 0;
}

export function workspaceSortRecencyOf(input: WorkspaceSortRecencyInput): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const workspace of input.items) {
    let latest = safeStampOf(workspace.updatedAt);
    for (const id of workspace.sessionIds) {
      if (input.archivedIds.has(id)) continue;
      const row = input.sessions.byId[id];
      if (row === undefined || !sessionAdmittedOf({ origin: row.origin, blank: row.blank })) continue;
      if (Number.isFinite(row.updatedAt) && row.updatedAt > latest) latest = row.updatedAt;
    }
    out.set(workspace.workspaceId, latest);
  }
  return out;
}
