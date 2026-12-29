import type {
  SessionStatusSnapshot,
  SessionSummary,
  SessionsSnapshot,
  Translate,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { sessionNode, sessionRows, type PendingInteractionKind } from './session-node';

export type AttentionSeverity = 'warning' | 'ongoing' | 'done';

export interface WorkspaceAttention {
  readonly severity: AttentionSeverity;
  readonly count: number;
  readonly pending?: PendingInteractionKind | undefined;
}

export interface LongTaskPresence {
  readonly bySession: ReadonlySet<string>;
  readonly byWorkspace: ReadonlyMap<string, number>;
  readonly waitingBySession: ReadonlySet<string>;
  readonly waitingByWorkspace: ReadonlyMap<string, number>;
  readonly doneBySession: ReadonlySet<string>;
  readonly doneByWorkspace: ReadonlyMap<string, number>;
}

function longTaskWaitingStatus(status: string | undefined): boolean {
  return status === 'needs-human' || status === 'needs-login';
}

function longTaskSettledStatus(status: string | undefined): boolean {
  return status === 'ok' || status === 'failed' || status === 'stopped';
}

export function longTaskPresenceOf(
  rows: readonly {
    readonly workspace: string;
    readonly session?: string | undefined;
    readonly status?: string | undefined;
    readonly seen?: boolean | undefined;
  }[],
): LongTaskPresence {
  const bySession = new Set<string>();
  const byWorkspace = new Map<string, number>();
  const waitingBySession = new Set<string>();
  const waitingByWorkspace = new Map<string, number>();
  const doneBySession = new Set<string>();
  const doneByWorkspace = new Map<string, number>();
  for (const row of rows) {
    if (longTaskSettledStatus(row.status)) {
      if (row.seen === true) continue;
      if (row.session !== undefined) doneBySession.add(row.session);
      doneByWorkspace.set(row.workspace, (doneByWorkspace.get(row.workspace) ?? 0) + 1);
      continue;
    }
    if (row.session !== undefined) bySession.add(row.session);
    byWorkspace.set(row.workspace, (byWorkspace.get(row.workspace) ?? 0) + 1);
    if (!longTaskWaitingStatus(row.status)) continue;
    if (row.session !== undefined) waitingBySession.add(row.session);
    waitingByWorkspace.set(row.workspace, (waitingByWorkspace.get(row.workspace) ?? 0) + 1);
  }
  return { bySession, byWorkspace, waitingBySession, waitingByWorkspace, doneBySession, doneByWorkspace };
}

export interface Attention {
  readonly byWorkspace: ReadonlyMap<string, WorkspaceAttention>;
  readonly elsewhere: WorkspaceAttention | null;
  readonly overall: WorkspaceAttention | null;
}

export interface AttentionInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly currentWorkspaceId: string | null;
}

const RANK: Record<AttentionSeverity, number> = { warning: 2, done: 1, ongoing: 0 };

const LIST_ORDER: Record<AttentionSeverity, number> = { warning: 0, done: 1, ongoing: 2 };

export function attentionListRank(attention: WorkspaceAttention | null | undefined): number {
  return attention === null || attention === undefined ? 3 : LIST_ORDER[attention.severity];
}

const SENTENCES: Record<AttentionSeverity, { readonly one: string; readonly other: string }> = {
  warning: { one: 'project.attention.warning.one', other: 'project.attention.warning.other' },
  ongoing: { one: 'project.attention.running.one', other: 'project.attention.running.other' },
  done: { one: 'project.attention.done.one', other: 'project.attention.done.other' },
};

function sentenceOf(
  t: Translate,
  count: number,
  keys: { readonly one: string; readonly other: string },
): string {
  return t(count === 1 ? keys.one : keys.other, { n: count });
}

const WORDS: Record<AttentionSeverity, string> = {
  warning: 'project.attention.state.warning',
  ongoing: 'project.attention.state.running',
  done: 'project.attention.state.done',
};

const PENDING_SENTENCES: Record<PendingInteractionKind, { readonly one: string; readonly other: string }> = {
  approval: { one: 'project.attention.approval.one', other: 'project.attention.approval.other' },
  'plan-review': { one: 'project.attention.planReview.one', other: 'project.attention.planReview.other' },
  question: { one: 'project.attention.answer.one', other: 'project.attention.answer.other' },
};

const PENDING_WORDS: Record<PendingInteractionKind, string> = {
  approval: 'project.attention.state.approval',
  'plan-review': 'project.attention.state.planReview',
  question: 'project.attention.state.answer',
};

const NO_IDS: ReadonlySet<string> = new Set();

interface SessionAttention {
  readonly severity: AttentionSeverity;
  readonly pending?: PendingInteractionKind | undefined;
}

function sessionAttention(
  summary: SessionSummary,
  statusById: SessionStatusSnapshot,
  sessions: SessionsSnapshot,
  longTaskIds: ReadonlySet<string> = NO_IDS,
  longTaskWaitingIds: ReadonlySet<string> = NO_IDS,
): SessionAttention | undefined {
  const node = sessionNode(summary, statusById, sessions, NO_IDS, NO_IDS, longTaskIds, longTaskWaitingIds);
  if (node.pendingInteraction !== undefined) {
    return { severity: 'warning', pending: node.pendingInteraction };
  }
  if (node.longTaskWaiting) return { severity: 'warning' };
  if (node.running || node.runningSubagentCount > 0 || node.longTask) return { severity: 'ongoing' };
  if (node.completed) return { severity: 'done' };
  return undefined;
}

function sessionAttentionOf(
  summary: SessionSummary,
  statusById: SessionStatusSnapshot,
  sessions: SessionsSnapshot,
  longTasks: LongTaskPresence | undefined,
): SessionAttention | undefined {
  return sessionAttention(summary, statusById, sessions, longTasks?.bySession, longTasks?.waitingBySession);
}

export function attentionOfSession(
  summary: SessionSummary,
  statusById: SessionStatusSnapshot,
  sessions: SessionsSnapshot,
  longTaskIds: ReadonlySet<string> = NO_IDS,
  longTaskWaitingIds: ReadonlySet<string> = NO_IDS,
): AttentionSeverity | undefined {
  return sessionAttention(summary, statusById, sessions, longTaskIds, longTaskWaitingIds)?.severity;
}

export interface AttentionPickInput {
  readonly workspace: WorkspaceView | null;
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly longTasks?: LongTaskPresence | undefined;
}

export function attentionSessionIdOf(input: AttentionPickInput): string | null {
  const workspace = input.workspace;
  if (workspace === null) return null;

  let best: SessionSummary | undefined;
  let bestRank = -1;
  for (const summary of sessionRows(workspace.sessionIds, input.sessions, input.archivedIds)) {
    const ofSession = sessionAttentionOf(summary, input.statusById, input.sessions, input.longTasks);
    if (ofSession === undefined) continue;
    const rank = RANK[ofSession.severity];
    if (best === undefined || rank > bestRank || (rank === bestRank && isLater(summary, best))) {
      best = summary;
      bestRank = rank;
    }
  }
  return best?.id ?? null;
}

function isLater(left: SessionSummary, right: SessionSummary): boolean {
  if (left.updatedAt !== right.updatedAt) return left.updatedAt > right.updatedAt;
  return left.id < right.id;
}

export function attentionOf(input: AttentionInput): Attention {
  const byWorkspace = new Map<string, WorkspaceAttention>();
  let elsewhere: WorkspaceAttention | null = null;
  let overall: WorkspaceAttention | null = null;

  for (const workspace of input.workspaces) {
    let all = EMPTY_TALLY;
    let tagged = EMPTY_TALLY;

    for (const summary of sessionRows(workspace.sessionIds, input.sessions, input.archivedIds)) {
      const ofSession = sessionAttention(summary, input.statusById, input.sessions);
      if (ofSession === undefined) continue;
      all = tallyAttention(all, ofSession);
      if (ofSession.severity !== 'ongoing') tagged = tallyAttention(tagged, ofSession);
    }

    if (all.severity === undefined) continue;
    byWorkspace.set(workspace.workspaceId, workspaceAttentionOf(all.severity, all));
    if (tagged.severity === undefined) continue;

    const own = workspaceAttentionOf(tagged.severity, tagged);
    overall = merge(overall, own);
    if (workspace.workspaceId !== input.currentWorkspaceId) elsewhere = merge(elsewhere, own);
  }

  return { byWorkspace, elsewhere, overall };
}

interface AttentionTally {
  readonly severity: AttentionSeverity | undefined;
  readonly count: number;
  readonly pending: PendingInteractionKind | undefined;
}

const EMPTY_TALLY: AttentionTally = { severity: undefined, count: 0, pending: undefined };

function tallyAttention(current: AttentionTally, next: SessionAttention): AttentionTally {
  if (current.severity === undefined || RANK[next.severity] > RANK[current.severity]) {
    return { severity: next.severity, count: 1, pending: next.pending };
  }
  if (next.severity !== current.severity) return current;
  return {
    severity: current.severity,
    count: current.count + 1,
    pending: current.pending === next.pending ? current.pending : undefined,
  };
}

function workspaceAttentionOf(severity: AttentionSeverity, tally: AttentionTally): WorkspaceAttention {
  return tally.pending === undefined
    ? { severity, count: tally.count }
    : { severity, count: tally.count, pending: tally.pending };
}

function merge(current: WorkspaceAttention | null, next: WorkspaceAttention): WorkspaceAttention {
  if (current === null || RANK[next.severity] > RANK[current.severity]) return next;
  if (next.severity !== current.severity) return current;
  const pending =
    current.severity === 'warning' && current.pending === next.pending ? current.pending : undefined;
  return pending === undefined
    ? { severity: current.severity, count: current.count + next.count }
    : { severity: current.severity, count: current.count + next.count, pending };
}

export function attentionLabel(attention: WorkspaceAttention, t: Translate): string {
  const keys =
    attention.severity === 'warning' && attention.pending !== undefined
      ? PENDING_SENTENCES[attention.pending]
      : SENTENCES[attention.severity];
  return sentenceOf(t, attention.count, keys);
}

export function attentionWordLabel(attention: WorkspaceAttention, t: Translate): string {
  if (attention.severity === 'warning' && attention.pending !== undefined) {
    return t(PENDING_WORDS[attention.pending]);
  }
  return t(WORDS[attention.severity]);
}
