import type {
  ActivityEntry,
  MarketSnapshot,
  MarketViewSnapshot,
  ReadEntry,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { checkPartsOf } from '../market-sections/market-check-progress';
import { marketUnitUsableOf } from '../display/market-unit-usable';
import { activityMessageOf, failureFactsOf, workbenchFailureDetailOf } from '../failure/market-failure-facts';
import { failureEntriesOf, retryOf } from '../failure/market-failure-latest';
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
import { checkingRow, removedRow, restartRequiredRow, unconfirmedRow } from './market-row-finalize';
import type { MarketRow } from './market-row-types';
import { pendingRowOf, withPinnedRow, type Pending } from './market-pending-rows';
import type { MarketNameMap } from './market-names';
import { marketSections } from '../market-sections/market-sections';
import { originTargetOf, rowIdOfEntry, targetIdOfRow, targetKindOf } from '../market-state/market-target';
import { badgeOfRows } from '../display/market-display-helpers';
import { targetDisplayOf } from './market-target-display';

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
  if (rowIdOfEntry(entry) !== pending.id) return false;
  if (pending.requestId !== undefined && entry.requestId === pending.requestId) return false;
  return pending.requestIds?.includes(entry.requestId) !== true;
}

export { emptyMarketSnapshot } from '../display/market-empty-snapshot';

export { progressStepOf } from '../display/market-display-helpers';

function withChecking(rows: readonly MarketRow[], checking: boolean): MarketRow[] {
  if (!checking) return [...rows];
  return rows.map((row) => checkingRow(row));
}

function withTerminal(rows: readonly MarketRow[], terminal: ReadonlyMap<string, TerminalState>): MarketRow[] {
  return rows.map((row): MarketRow => {
    const state = terminal.get(targetIdOfRow(row));
    if (state === 'restart-required') return restartRequiredRow(row);
    if (state === 'removed') return removedRow(row);
    if (state === 'unconfirmed') return unconfirmedRow(row);
    if (state === 'succeeded' && row.state === 'unknown') return checkingRow(row);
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

function activitiesOf(
  target: string,
  row: MarketRow | undefined,
  latest: readonly ActivityEntry[],
): ActivityEntry[] {
  const main = row !== undefined && row.kind !== 'plugin' && row.kind !== 'workbench';
  const pkg = main ? row.pkg : undefined;
  return latest.filter((entry) => {
    const origin = originTargetOf(entry);
    if (entry.target === target) return true;
    if (origin !== undefined && origin !== entry.target && origin === target) return true;
    return pkg !== undefined && pkg !== '' && targetKindOf(entry.target) === 'spec' && entry.target.includes(pkg);
  });
}

function readsOf(
  target: string,
  reads: readonly ReadEntry[],
  activities: readonly ActivityEntry[],
): ReadEntry[] {
  const wanted = new Set<string>([target]);
  for (const entry of activities) {
    wanted.add(entry.target);
    const origin = originTargetOf(entry);
    if (origin !== undefined) wanted.add(origin);
  }
  return reads.filter((read) => read.scope.mode === 'all' || read.scope.targets.some((one) => wanted.has(one)));
}

function latestActivitiesOf(activity: readonly ActivityEntry[]): Map<string, ActivityEntry> {
  const latest = new Map<string, ActivityEntry>();
  for (const entry of activity) {
    const current = latest.get(entry.target);
    if (
      current === undefined ||
      entry.startedAt > current.startedAt ||
      (entry.startedAt === current.startedAt && entry.requestId > current.requestId)
    ) {
      latest.set(entry.target, entry);
    }
  }
  return latest;
}

function targetDisplaysOf(
  snapshot: MarketSnapshot,
  clientFacts: ClientFacts,
  rows: readonly MarketRow[],
  latest: ReadonlyMap<string, ActivityEntry>,
): {
  readonly progress: Map<string, MarketProgress>;
  readonly terminal: Map<string, TerminalState>;
  readonly terminalAt: Map<string, number>;
} {
  const rowKeys = new Map<string, MarketRow>();
  for (const row of rows) {
    const id = targetIdOfRow(row);
    if (!rowKeys.has(id)) rowKeys.set(id, row);
  }
  const keys = new Set<string>(rowKeys.keys());
  for (const target of clientFacts.rowTargets ?? []) keys.add(target);
  for (const entry of latest.values()) {
    keys.add(entry.target);
    const origin = originTargetOf(entry);
    if (origin !== undefined) keys.add(origin);
  }
  for (const record of snapshot.restartRequired) keys.add(record.target);
  for (const read of snapshot.reads) {
    if (read.scope.mode !== 'targets') continue;
    for (const target of read.scope.targets) keys.add(target);
  }
  const progress = new Map<string, MarketProgress>();
  const terminal = new Map<string, TerminalState>();
  const terminalAt = new Map<string, number>();
  const latestList = [...latest.values()];
  for (const target of keys) {
    const row = rowKeys.get(target);
    const activities = activitiesOf(target, row, latestList);
    const display = targetDisplayOf({
      target,
      ...(row?.pkg === undefined ? {} : { pkg: row.pkg }),
      ...(row === undefined ? {} : { row }),
      activities,
      reads: readsOf(target, snapshot.reads, activities),
      restarts: snapshot.restartRequired.filter((record) => record.target === target),
      facts: { client: clientFacts, market: snapshot.facts },
      serverNow: snapshot.serverNow,
    });
    if (display.progress !== undefined) progress.set(target, display.progress);
    if (display.terminal !== undefined) terminal.set(target, display.terminal);
    if (display.at !== undefined) terminalAt.set(target, display.at);
  }
  return { progress, terminal, terminalAt };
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
  const latest = latestActivitiesOf(snapshot.activity);
  const { progress, terminal, terminalAt } = targetDisplaysOf(snapshot, clientFacts, rows, latest);
  const checkProgress = checkPartsOf(snapshot.reads, snapshot.serverNow);
  const displayRows = withTerminal(withChecking(rows, clientFacts.checking === true), terminal).filter(
    (row) => !(terminal.get(targetIdOfRow(row)) === 'removed' && row.version?.installed !== undefined),
  );
  const mainRows = displayRows.filter((row) => row.kind !== 'plugin' && row.kind !== 'workbench');
  const inProgress = mainRows.filter((row) => progress.has(targetIdOfRow(row)));
  const pluginRows = displayRows.filter(
    (row) => row.kind === 'plugin' && terminal.get(targetIdOfRow(row)) !== 'removed',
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
    self: displayRows.find((row) => row.kind === 'workbench'),
    installedList: displayRows.filter(
      (row) => row.kind !== 'plugin' && row.kind !== 'workbench' && (row.state === 'installed' || row.state === 'inactive'),
    ),
    pluginList: pluginRows,
    inProgress,
    sections,
    unitUsable: marketUnitUsableOf(snapshot.facts.capabilities),
    progress,
    checkProgress,
    terminal,
    terminalAt,
    failures: failureEntriesOf(
      latest,
      (entry) => rowIdOfEntry(entry),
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
          id: rowIdOfEntry(entry),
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
