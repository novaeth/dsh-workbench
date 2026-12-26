import { marketCapabilityUsable } from '@dsh-workbench/shared';
import type {
  ActivityEntry,
  MarketSnapshot,
  MarketSnapshotFacts,
  MarketViewSnapshot,
  ReadEntry,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { checkProgressOf } from '../market-sections/market-check-progress';
import { activityMessageOf, failureFactsOf, workbenchFailureDetailOf } from '../failure/market-failure-facts';
import { awaitingVerificationOf } from '../market-state/market-awaiting';
import { depSettledOf, failureEntriesOf, retryOf } from '../failure/market-failure-latest';
import type {
  ClientFacts,
  MarketDisplayState,
  MarketNoticeReason,
  MarketProgress,
  TerminalState,
} from './market-display-types';

export type {
  ClientFacts,
  MarketDisplayState,
  MarketNoticeReason,
  MarketNoticeView,
  MarketProgress,
  MarketProgressPhase,
  TerminalState,
} from './market-display-types';

import { depsUnknownOf as capabilityUnknownOf, problemsOf } from './market-read-problems';
import type { MarketReadState } from './market-read-problems';
import type { MarketSection } from '../market-sections/market-sections';
import type { PanelHint } from '../../panel-hint';
import { MARKET_STATE_KEY } from './market-rows';
import { WORKBENCH_ROW_ID } from './market-workbench-row';
import type { MarketRow } from './market-row-types';
import { pendingRowOf, withPinnedRow, type Pending } from './market-pending-rows';
import type { MarketNameMap } from './market-names';
import type { SharedRow } from '../market-detail/market-shared-rows';
import { marketSections } from '../market-sections/market-sections';
import { newestSpecEntryOf, terminalOfEntry } from '../market-state/market-terminal';
import {
  aliasSpecProgress,
  badgeOfRows,
  originTargetOf,
  progressStepOf,
  rowIdOfTarget,
  targetIdOfRow,
} from '../display/market-display-helpers';

export type { MarketViewSnapshot };


export type {
  MarketProblems,
  MarketReadProblem,
  MarketReadProblemKind,
  MarketReadProblems,
  MarketReadState,
} from './market-read-problems';

function noticeReasonOf(code: string): MarketNoticeReason {
  if (code === 'timeout') return 'timeout';
  if (code === 'network') return 'network';
  return 'http';
}

function pendingSupersedesEntry(entry: ActivityEntry, pending: Pending | null | undefined): boolean {
  if (pending === null || pending === undefined) return false;
  if (rowIdOfTarget(originTargetOf(entry) ?? entry.target) !== pending.id) return false;
  if (pending.requestId !== undefined && entry.requestId === pending.requestId) return false;
  return pending.requestIds?.includes(entry.requestId) !== true;
}

function marketUnitUsable(
  capabilities: MarketSnapshotFacts['capabilities'],
): ReadonlyMap<string, boolean> {
  return new Map(
    Object.entries(capabilities ?? {}).map(([unit, capability]) => [unit, marketCapabilityUsable(capability)]),
  );
}

export { emptyMarketSnapshot } from '../display/market-empty-snapshot';

export { aliasSpecProgress, progressStepOf, targetIdOfId, targetIdOfRow } from '../display/market-display-helpers';

function workbenchUpdateLanded(facts: MarketSnapshotFacts): boolean {
  const state = facts.selfUpdate?.state;
  return state === 'ok' || state === 'pending-restart';
}

function workbenchRowInFlight(rows: readonly MarketRow[]): boolean {
  const row = rows.find((one) => one.workbench === true);
  return row?.selfUpdateProgress !== undefined;
}

function holdWorkbenchProgress(input: {
  readonly rows: readonly MarketRow[];
  readonly facts: MarketSnapshotFacts;
  readonly entry: ActivityEntry | undefined;
  readonly progress: Map<string, MarketProgress>;
  readonly terminal: Map<string, TerminalState>;
  readonly terminalAt: Map<string, number>;
}): void {
  const { rows, facts, entry, progress, terminal, terminalAt } = input;
  const landed = workbenchUpdateLanded(facts);
  const ownedByUpdate = entry === undefined || entry.kind === 'updating';
  if (!workbenchRowInFlight(rows)) {
    if (landed && ownedByUpdate) progress.delete(WORKBENCH_ROW_ID);
    return;
  }
  terminal.delete(WORKBENCH_ROW_ID);
  terminalAt.delete(WORKBENCH_ROW_ID);
  if (progress.has(WORKBENCH_ROW_ID)) return;
  progress.set(WORKBENCH_ROW_ID, {
    requestId: entry?.requestId ?? WORKBENCH_ROW_ID,
    kind: 'updating',
    phase: 'awaiting-landing',
    slow: false,
  });
}

function withChecking(rows: readonly MarketRow[], checking: boolean): MarketRow[] {
  if (!checking) return [...rows];
  return rows.map((row): MarketRow =>
    row.state === 'unknown'
      ? { ...row, state: 'checking' as const, stateKey: 'panels.market.checking', hint: undefined, note: undefined }
      : row,
  );
}

function withTerminal(rows: readonly MarketRow[], terminal: ReadonlyMap<string, TerminalState>): MarketRow[] {
  return rows.map((row): MarketRow => {
    const state = terminal.get(targetIdOfRow(row));
    if (state === 'restart-required') {
      const { reinstall: _reinstall, moduleUpdate: _moduleUpdate, ...rest } = row;
      return {
        ...rest,
        state: 'inactive' as const,
        level: 'attention' as const,
        stateKey: MARKET_STATE_KEY.inactive,
        canUpdate: false,
        updateDependency: false,
        dependencyIds: [],
      };
    }
    if (state === 'removed') {
      const { level: _level, ...rest } = row;
      return { ...rest, state: 'missing' as const, stateKey: 'panels.market.removed' };
    }
    if (state === 'unconfirmed') {
      const { stateKey: _stateKey, note: _note, level: _level, ...rest } = row;
      return { ...rest, state: 'unknown' as const, confirmRetry: true };
    }
    if (state === 'succeeded' && row.state === 'unknown') {
      return {
        ...row,
        state: 'checking' as const,
        stateKey: 'panels.market.checking',
        hint: undefined,
        note: undefined,
      };
    }
    return row;
  });
}

export interface MarketDisplayInput {
  readonly snapshot: MarketSnapshot;
  readonly facts: ClientFacts;
  readonly rows?: readonly MarketRow[];
  readonly self?: MarketRow | undefined;
  readonly installedList?: readonly MarketRow[];
  readonly pluginList?: readonly MarketRow[];
  readonly readState?: MarketReadState | undefined;
  readonly pinned?: MarketRow | undefined;
  readonly removing?: string | null | undefined;
  readonly names?: MarketNameMap | undefined;
}

const NO_NAMES: MarketNameMap = new Map();

export function deriveMarketDisplay(input: MarketDisplayInput): MarketDisplayState {
  const snapshot = input.snapshot;
  const clientFacts = input.facts;
  const pending = clientFacts.pending ?? null;
  const baseRows = input.rows ?? [];
  const pendingRow = pendingRowOf({
    pending,
    removing: input.removing ?? null,
    rows: baseRows,
    names: input.names ?? NO_NAMES,
  });
  const catalogRows = withPinnedRow(
    pendingRow === undefined ? baseRows : [...baseRows, pendingRow],
    input.pinned,
  );
  const rows = [
    ...(input.self === undefined ? [] : [input.self]),
    ...catalogRows,
    ...(input.installedList ?? []),
    ...(input.pluginList ?? []),
  ];
  const readState = input.readState;
  const problems = problemsOf(readState?.problems);
  const depsUnknownOf = (id: string): boolean => capabilityUnknownOf(readState?.capabilities, id);
  const progress = new Map<string, MarketProgress>();
  const terminal = new Map<string, TerminalState>();
  const terminalAt = new Map<string, number>();
  const latest = new Map<string, ActivityEntry>();
  for (const entry of snapshot.activity) {
    const current = latest.get(entry.target);
    if (current === undefined || entry.startedAt > current.startedAt || (entry.startedAt === current.startedAt && entry.requestId > current.requestId)) {
      latest.set(entry.target, entry);
    }
  }
  for (const [target, entry] of latest) {
    const origin = originTargetOf(entry);
    if (entry.status === 'working' || entry.status === 'awaiting-landing' || entry.status === 'queued' || entry.status === 'interrupted') {
      const progressEntry: MarketProgress = {
        ...(entry.label === undefined ? {} : { label: entry.label }),
        requestId: entry.requestId,
        kind: entry.kind,
        phase: entry.status,
        slow: snapshot.serverNow - entry.startedAt > 15_000,
        ...(entry.progress === undefined ? {} : { step: progressStepOf(entry) }),
      };
      progress.set(target, progressEntry);
      if (origin !== undefined && origin !== target) progress.set(origin, progressEntry);
      continue;
    }
    if (entry.status === 'failed' && depSettledOf(snapshot.facts.capabilities, entry.target)) continue;
    if (awaitingVerificationOf(snapshot.reads, entry, [target, origin])) {
      progress.set(target, { requestId: entry.requestId, kind: entry.kind, phase: 'confirming', slow: false });
      continue;
    }
    const state = terminalOfEntry(entry);
    if (state === undefined) continue;
    terminal.set(target, state);
    terminalAt.set(target, entry.startedAt);
    if (origin !== undefined && origin !== target) {
      terminal.set(origin, state);
      terminalAt.set(origin, entry.startedAt);
    }
  }
  for (const row of rows) {
    if (row.plugin === true || row.workbench === true) continue;
    const unitTarget = targetIdOfRow(row);
    if (!unitTarget.startsWith('unit:')) continue;
    const spec = newestSpecEntryOf(row, latest);
    if (spec === undefined) continue;
    const direct = latest.get(unitTarget);
    if (direct !== undefined && direct.startedAt > spec.startedAt) continue;
    const state = terminalOfEntry(spec);
    if (state === undefined) {
      terminal.delete(unitTarget);
      terminalAt.delete(unitTarget);
      continue;
    }
    terminal.set(unitTarget, state);
    terminalAt.set(unitTarget, spec.startedAt);
  }
  holdWorkbenchProgress({
    rows,
    facts: snapshot.facts,
    entry: latest.get(WORKBENCH_ROW_ID),
    progress,
    terminal,
    terminalAt,
  });
  for (const record of snapshot.restartRequired) {
    if (progress.has(record.target)) continue;
    const existing = terminal.get(record.target);
    if (
      existing === 'failed' ||
      existing === 'unconfirmed' ||
      existing === 'probe-timeout' ||
      existing === 'unknown' ||
      existing === 'absent' ||
      existing === 'removed'
    ) {
      continue;
    }
    if (record.state === 'pending') terminal.set(record.target, 'restart-required');
    if (record.state === 'confirming') {
      terminal.delete(record.target);
      progress.set(record.target, {
        requestId: record.requestId,
        kind: 'installing',
        phase: 'confirming',
        slow: false,
      });
    }
  }
  for (const read of snapshot.reads) {
    if (read.purpose !== 'landing' || read.status !== 'failed') continue;
    const targets = read.scope.mode === 'targets' ? read.scope.targets : (clientFacts.rowTargets ?? []);
    for (const target of targets) {
      const entry = latest.get(target);
      if (entry === undefined || entry.requestId !== read.requestId) continue;
      if (entry.status !== 'awaiting-landing' && entry.status !== 'interrupted') continue;
      progress.delete(target);
      terminal.set(target, 'failed');
    }
  }
  const unknownTargets = new Set(
    rows.filter((row) => row.state === 'unknown' || row.state === 'unchecked').map(targetIdOfRow),
  );
  const latestReads = new Map<string, ReadEntry>();
  for (const read of snapshot.reads) {
    if (read.purpose !== 'global' && read.purpose !== 'verification') continue;
    const targets = read.scope.mode === 'targets' ? read.scope.targets : (clientFacts.rowTargets ?? []);
    for (const target of targets) {
      const current = latestReads.get(target);
      if (current === undefined || read.startedAt > current.startedAt) latestReads.set(target, read);
    }
  }
  for (const [target, read] of latestReads) {
    const stale =
      read.status === 'completed' &&
      read.concludedAt !== undefined &&
      read.concludedAt < clientFacts.clientSessionStartedAt;
    if (stale) {
      if (progress.has(target)) continue;
      const existing = terminal.get(target);
      if (existing !== 'failed' && existing !== 'unconfirmed') {
        progress.delete(target);
        if (clientFacts.lastConclusions?.has(target) !== true) terminal.set(target, 'unknown');
      }
      continue;
    }
    if (read.status === 'failed') {
      const existing = terminal.get(target);
      if (existing !== 'failed' && existing !== 'unconfirmed') {
        progress.delete(target);
        terminal.set(target, read.purpose === 'landing' ? 'failed' : 'probe-timeout');
      }
      continue;
    }
    if (read.status === 'completed' && read.purpose === 'verification') {
      const live = progress.get(target);
      if (live !== undefined && live.phase !== 'interrupted') continue;
      if (terminal.has(target)) continue;
      progress.delete(target);
      const removing = latest.get(target)?.kind === 'removing';
      if (read.outcome === 'confirmed') terminal.set(target, removing ? 'removed' : 'succeeded');
      else if (read.outcome === 'not-installed') terminal.set(target, removing ? 'removed' : 'failed');
      else terminal.set(target, 'unknown');
      continue;
    }
    if (progress.has(target) || terminal.has(target)) continue;
    if (read.status === 'running' && unknownTargets.has(target)) {
      progress.set(target, {
        requestId: read.requestId ?? read.readId,
        kind: 'checking',
        phase: 'checking',
        slow: snapshot.serverNow - read.startedAt > 15_000,
      });
    }
    if (read.status === 'interrupted') {
      progress.set(target, {
        requestId: read.requestId ?? read.readId,
        kind: 'checking',
        phase: 'checking',
        slow: false,
      });
    }
  }
  const checkProgress = checkProgressOf(snapshot.reads, snapshot.serverNow);
  const displayRows = withTerminal(withChecking(rows, clientFacts.checking === true), terminal).filter(
    (row) => !(terminal.get(targetIdOfRow(row)) === 'removed' && row.version?.installed !== undefined),
  );
  const mainRows = displayRows.filter((row) => row.plugin !== true && row.workbench !== true);
  aliasSpecProgress(progress, mainRows);
  const inProgress = mainRows.filter((row) => progress.has(targetIdOfRow(row)));
  const pluginRows = displayRows.filter(
    (row) => row.plugin === true && terminal.get(targetIdOfRow(row)) !== 'removed',
  );
  const sections: MarketSection[] = [
    ...marketSections(mainRows),
    ...(pluginRows.length === 0
      ? []
      : [{ id: 'plugin' as const, titleKey: 'panels.market.sectionPlugins', rows: pluginRows }]),
  ];
  const staleTargets = new Set<string>();
  let staleAll = false;
  const freshTargets = new Set<string>();
  let freshAll = false;
  for (const read of snapshot.reads) {
    if (read.status !== 'completed' || (read.purpose !== 'global' && read.purpose !== 'verification')) continue;
    if (read.concludedAt === undefined) continue;
    if (read.concludedAt >= clientFacts.clientSessionStartedAt) {
      if (read.scope.mode === 'all') freshAll = true;
      else for (const target of read.scope.targets) freshTargets.add(target);
      continue;
    }
    if (read.scope.mode === 'all') staleAll = true;
    else for (const target of read.scope.targets) staleTargets.add(target);
  }
  if (freshAll) {
    staleAll = false;
    staleTargets.clear();
  }
  for (const target of freshTargets) staleTargets.delete(target);
  const notice =
    snapshot.journalError === undefined
      ? clientFacts.snapshotError === undefined
        ? null
        : {
            kind: 'snapshot-error' as const,
            reason: noticeReasonOf(clientFacts.snapshotError.code),
            error: clientFacts.snapshotError,
            action: 'retry' as const,
          }
      : { kind: 'journal-error' as const, text: snapshot.journalError, action: 'retry' as const };
  const badge: PanelHint | null = badgeOfRows(displayRows, terminal, progress);
  const baseReadFailure = (() => {
    for (let index = snapshot.reads.length - 1; index >= 0; index -= 1) {
      const read = snapshot.reads[index];
      if (
        read !== undefined &&
        read.status === 'failed' &&
        read.purpose === 'global' &&
        (read.concludedAt === undefined || read.concludedAt >= clientFacts.clientSessionStartedAt)
      ) {
        return read.reason;
      }
    }
    return null;
  })();
  return {
    marketRows: displayRows,
    self: displayRows.find((row) => row.workbench === true),
    installedList: displayRows.filter(
      (row) => row.plugin !== true && row.workbench !== true && (row.state === 'installed' || row.state === 'inactive'),
    ),
    pluginList: pluginRows,
    inProgress,
    sections,
    unitUsable: marketUnitUsable(snapshot.facts.capabilities),
    progress,
    checkProgress,
    terminal,
    terminalAt,
    failures: failureEntriesOf(
      latest,
      (entry) => rowIdOfTarget(originTargetOf(entry) ?? entry.target),
      snapshot.facts.capabilities,
    )
      .filter((entry) => !pendingSupersedesEntry(entry, clientFacts.pending))
      .sort((left, right) => right.startedAt - left.startedAt)
      .map((entry) => {
        const retry = retryOf(entry);
        const workbench = entry.landing === 'workbench';
        const detail = workbench
          ? workbenchFailureDetailOf(entry, snapshot.facts.selfUpdate?.tail)
          : undefined;
        return {
          id: rowIdOfTarget(entry.origin ?? entry.target),
          message: workbench ? '' : activityMessageOf(entry),
          kind: entry.kind,
          target: entry.target,
          requestId: entry.requestId,
          ...(entry.failureCode === undefined ? {} : { code: entry.failureCode }),
          ...(entry.restored === undefined ? {} : { restored: entry.restored }),
          ...failureFactsOf(entry),
          ...(detail === undefined ? {} : { detail }),
          ...(retry === undefined ? {} : { retry }),
        };
      }),
    notice,
    snapshotRetrying: clientFacts.snapshotRetrying === true,
    snapshotLoading: clientFacts.snapshotLoading === true,
    readFailure: baseReadFailure ?? (problems.list === null ? null : (problems.list.detail ?? '')),
    problems,
    depsUnknownOf,
    badge,
    readRequest:
      staleTargets.size > 0
        ? { reason: 'f5', scope: { mode: 'targets', targets: [...staleTargets] } }
        : staleAll
          ? { reason: 'f5', scope: { mode: 'all' } }
          : null,
    revision: snapshot.revision,
    epoch: snapshot.epoch,
  };
}

export function buildMarketDisplay(
  snapshot: MarketSnapshot,
  clientFacts: ClientFacts,
  rows: readonly MarketRow[] = [],
  _shared: readonly SharedRow[] = [],
  readState?: MarketReadState,
): MarketDisplayState {
  return deriveMarketDisplay({
    snapshot,
    facts: clientFacts,
    rows,
    ...(readState === undefined ? {} : { readState }),
  });
}
