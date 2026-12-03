import type { Translate } from '@dsh-workbench/shared';
import type { UnreadableModule } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  ActivityEntry,
  ActivityKind,
  LandingKind,
  MarketSnapshot,
  MarketTargetId,
  MarketViewSnapshot,
  ReadEntry,
  ReadReason,
  ReadScope,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketSection } from './market-sections';
import type { PanelHint } from '../panel-hint';
import type { MarketFailure, MarketRow, ModuleUpdate } from './market-row-types';
import { SHARED_STATE_KEY, type SharedRow } from './market-shared-rows';
import { MARKET_STATE_KEY } from './market-rows';
import { marketSections } from './market-sections';

type TargetId = MarketTargetId;
export type { MarketViewSnapshot };


type MarketProgressPhase = 'queued' | 'working' | 'awaiting-landing' | 'confirming' | 'interrupted' | 'checking';
export interface MarketProgress {
  readonly requestId: string;
  readonly label?: string;
  readonly kind: ActivityKind | 'checking';
  readonly phase: MarketProgressPhase;
  readonly slow: boolean;
}

export type TerminalState =
  | 'restart-required'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'overridden'
  | 'unconfirmed'
  | 'unknown'
  | 'probe-timeout'
  | 'absent'
  | 'removed';

export interface MarketNoticeView {
  readonly kind: 'action' | 'journal-error' | 'snapshot-error';
  readonly text: string | null;
  readonly action?: 'retry' | 'repair' | 'dismiss';
}

export interface MarketDisplayState {
  readonly marketRows: readonly MarketRow[];
  readonly self: MarketRow | undefined;
  readonly installedList: readonly MarketRow[];
  readonly pluginList: readonly MarketRow[];
  readonly sharedRows: readonly SharedRow[];
  readonly inProgress: readonly MarketRow[];
  readonly sections: readonly MarketSection[];
  readonly configRows: readonly MarketRow[];
  readonly unitUsable: ReadonlyMap<string, boolean>;
  readonly progress: ReadonlyMap<string, MarketProgress>;
  readonly terminal: ReadonlyMap<string, TerminalState>;
  readonly failures: readonly MarketFailure[];
  readonly notice: MarketNoticeView | null;
  readonly readFailure: string | null;
  readonly unreadable?: readonly UnreadableModule[];
  readonly badge: PanelHint | null;
  readonly readRequest: { readonly reason: 'f5'; readonly scope: ReadScope } | null;
  readonly revision: number;
  readonly epoch: string;
}

export interface SectionFacts {
  readonly defaults: ReadonlySet<string>;
  readonly held: ReadonlySet<string>;
  readonly updates: Readonly<Record<string, ModuleUpdate>>;
  readonly listed: ReadonlySet<string>;
  readonly installable: ReadonlySet<string>;
  readonly settling: boolean;
  readonly freshness: string;
  readonly installedRead: string;
  readonly readStale: boolean;
  readonly marketProblem: string | null;
  readonly modulesCheck: string;
  readonly pluginsCheck: string;
  readonly names: ReadonlyMap<string, string>;
  readonly titleOf: (title: { readonly unit?: string } | undefined) => string;
  readonly toldAt: number | null;
  readonly t: Translate;
}

export interface ClientFacts {
  readonly section?: SectionFacts;
  readonly clientSessionStartedAt: number;
  readonly lastConclusions?: ReadonlySet<string>;
  readonly rowTargets?: ReadonlySet<string>;
  readonly snapshotError?: string;
}

export function stateKeyOf(row: MarketRow | SharedRow): string {
  return 'kind' in row ? SHARED_STATE_KEY[row.state] : MARKET_STATE_KEY[row.state];
}

export type JournalEvent =
  | {
      readonly type: 'write-start';
      readonly requestId: string;
      readonly target: TargetId;
      readonly kind: ActivityKind;
      readonly landing: LandingKind;
      readonly at: number;
      readonly label?: string;
      readonly version?: string;
      readonly agent?: boolean;
    }
  | { readonly type: 'write-applied'; readonly requestId: string; readonly at: number }
  | {
      readonly type: 'read-start';
      readonly readId: string;
      readonly purpose: 'global' | 'landing' | 'verification';
      readonly scope: ReadScope;
      readonly at: number;
      readonly requestId?: string;
    }
  | {
      readonly type: 'read-completed';
      readonly readId: string;
      readonly outcome: 'concluded' | 'unchecked' | 'landed' | 'not-landed' | 'confirmed' | 'not-installed';
      readonly at: number;
    }
  | { readonly type: 'read-failed'; readonly readId: string; readonly reason: ReadReason; readonly at: number }
  | {
      readonly type: 'restart-required';
      readonly requestId: string;
      readonly target: TargetId;
      readonly kind: 'module' | 'plugin' | 'shared';
      readonly version?: string;
      readonly at: number;
    }
  | { readonly type: 'host-restart'; readonly at: number };

export function emptyMarketSnapshot(): MarketSnapshot {
  return {
    revision: 0,
    epoch: 'e0',
    serverNow: 0,
    facts: {
      installed: [],
      versions: [],
      plugins: [],
      workbenchVersion: null,
      selfUpdate: null,
      capabilities: null,
    },
    activity: [],
    reads: [],
    restartRequired: [],
  };
}

export function reduceMarketSnapshot(previous: MarketSnapshot, event: JournalEvent): MarketSnapshot {
  const next = {
    ...previous,
    revision: previous.revision + 1,
    serverNow: event.at,
    activity: [...previous.activity] as ActivityEntry[],
    reads: [...previous.reads] as ReadEntry[],
    restartRequired: [...previous.restartRequired] as RestartRequired[],
  };
  if (event.type === 'write-start') {
    if (next.activity.some((entry) => entry.requestId === event.requestId)) return next;
    next.activity.push({
      requestId: event.requestId,
      target: event.target,
      kind: event.kind,
      status: 'working',
      landing: event.landing,
      startedAt: event.at,
      ...(event.label === undefined ? {} : { label: event.label }),
      ...(event.version === undefined ? {} : { version: event.version }),
    });
    return next;
  }
  if (event.type === 'write-applied') {
    next.activity = next.activity.map((entry) =>
      entry.requestId === event.requestId ? { ...entry, status: 'awaiting-landing' } : entry,
    );
    return next;
  }
  if (event.type === 'read-start') {
    if (next.reads.some((read) => read.readId === event.readId)) return next;
    const base = { readId: event.readId, startedAt: event.at, ...(event.requestId === undefined ? {} : { requestId: event.requestId }) };
    const read: ReadEntry =
      event.purpose === 'global'
        ? { ...base, purpose: 'global', scope: event.scope, status: 'running' }
        : event.purpose === 'landing'
          ? { ...base, purpose: 'landing', scope: event.scope, status: 'running' }
          : { ...base, purpose: 'verification', scope: event.scope, status: 'running' };
    next.reads.push(read);
    return next;
  }
  if (event.type === 'read-completed') {
    next.reads = next.reads.map((read) =>
      read.readId === event.readId
        ? event.outcome === 'concluded'
          ? { ...read, status: 'completed', outcome: 'concluded', concludedAt: event.at }
          : event.outcome === 'landed' || event.outcome === 'not-landed' || event.outcome === 'confirmed' || event.outcome === 'not-installed'
            ? { ...read, status: 'completed', outcome: event.outcome, concludedAt: event.at }
            : { ...read, status: 'completed', outcome: 'unchecked', concludedAt: event.at }
        : read,
    ) as ReadEntry[];
    const read = next.reads.find((entry) => entry.readId === event.readId);
    if (read !== undefined && read.requestId !== undefined) {
      if (event.outcome === 'landed' || event.outcome === 'confirmed') {
        next.activity = next.activity.map((entry) =>
          entry.requestId === read.requestId
            ? { ...entry, status: 'succeeded', result: entry.kind === 'removing' ? 'removed' : 'installed' }
            : entry,
        );
      }
      if (event.outcome === 'not-installed') {
        next.activity = next.activity.map((entry) =>
          entry.requestId === read.requestId
            ? entry.kind === 'removing'
              ? { ...entry, status: 'succeeded', result: 'removed' }
              : { ...entry, status: 'failed', failure: 'not-installed' }
            : entry,
        );
      }
    }
    return next;
  }
  if (event.type === 'read-failed') {
    next.reads = next.reads.map((read) =>
      read.readId === event.readId ? { ...read, status: 'failed', reason: event.reason, concludedAt: event.at } : read,
    ) as ReadEntry[];
    const read = next.reads.find((entry) => entry.readId === event.readId);
    if (read?.requestId !== undefined) {
      next.activity = next.activity.map((entry) =>
        entry.requestId === read.requestId ? { ...entry, status: 'failed', failure: event.reason, reason: event.reason } : entry,
      );
    }
    return next;
  }
  if (event.type === 'restart-required') {
    next.activity = next.activity.map((entry) =>
      entry.requestId === event.requestId && entry.status !== 'failed'
        ? { ...entry, status: 'succeeded', result: 'installed' }
        : entry,
    );
    next.restartRequired.push({
      target: event.target,
      kind: event.kind,
      state: 'pending',
      since: event.at,
      requestId: event.requestId,
      reason: 'applied',
      ...(event.version === undefined ? {} : { version: event.version }),
    });
    return next;
  }
  next.activity = next.activity.map((entry) =>
    entry.status === 'working' || entry.status === 'awaiting-landing'
      ? { ...entry, status: 'interrupted' }
      : entry,
  );
  next.reads = next.reads.map((read) =>
    read.status === 'running' ? { ...read, status: 'interrupted' } : read,
  );
  next.restartRequired = next.restartRequired.map((record) =>
    record.state === 'pending' ? { ...record, state: 'confirming' } : record,
  );
  return next;
}

function badgeOfRows(
  rows: readonly MarketRow[],
  terminal: ReadonlyMap<string, TerminalState>,
  notice: { readonly kind: string; readonly text: string; readonly action: string } | null,
): PanelHint | null {
  if (notice !== null) return { labelKey: 'panels.market.hasProblem', tone: 'danger' };
  const hard = rows.some(
    (row) =>
      row.broken === true ||
      row.problem !== undefined ||
      (row.state === 'unusable' && row.updateFix !== true) ||
      row.state === 'broken',
  );
  if (hard) return { labelKey: 'panels.market.hasProblem', tone: 'danger' };
  const warning = (
    test: (row: MarketRow) => boolean,
    labelKey: string,
  ): PanelHint | null => (rows.some(test) ? { labelKey, tone: 'warning' } : null);
  return (
    warning((row) => terminal.get(targetIdOfId(row.id)) === 'restart-required', 'panels.market.pendingRestart') ??
    warning((row) => row.stateKey === 'panels.market.pluginVersionMismatch', 'panels.market.needsReinstall') ??
    warning(
      (row) =>
        row.state === 'older-on-disk' ||
        row.noticeKey === 'panels.market.workbenchNeedsUpdate' ||
        row.noticeKey === 'panels.market.versionNeedsWorkbenchVersion',
      'panels.market.workbenchNeedsUpdate',
    ) ??
    warning((row) => row.state === 'unusable' && row.updateFix === true, 'panels.market.needUpdate') ??
    warning((row) => row.followUp !== undefined || row.state === 'pending-followup', 'panels.market.pendingFollowUp') ??
    warning((row) => row.state === 'unchecked' || row.state === 'unknown', 'panels.market.unchecked') ??
    warning((row) => row.state === 'outdated' || row.state === 'needs-update', 'panels.market.hasNew')
  );
}

export function targetIdOfId(id: string): string {
  if (id.startsWith('unit:') || id.startsWith('plugin:') || id.startsWith('workbench:')) return id;
  if (id.startsWith('extension:')) return `shared:${id}`;
  if (id.startsWith('lib:')) return `shared:${id}`;
  return `unit:${id}`;
}

export function targetIdOfRow(row: MarketRow): string {
  return targetIdOfId(row.id);
}

export function buildMarketDisplay(
  snapshot: MarketSnapshot,
  clientFacts: ClientFacts,
  rows: readonly MarketRow[] = [],
  shared: readonly SharedRow[] = [],
): MarketDisplayState {
  const progress = new Map<string, MarketProgress>();
  const terminal = new Map<string, TerminalState>();
  const latest = new Map<string, ActivityEntry>();
  for (const entry of snapshot.activity) {
    const current = latest.get(entry.target);
    if (current === undefined || entry.startedAt > current.startedAt || (entry.startedAt === current.startedAt && entry.requestId > current.requestId)) {
      latest.set(entry.target, entry);
    }
  }
  for (const [target, entry] of latest) {
    if (entry.status === 'working' || entry.status === 'awaiting-landing' || entry.status === 'queued' || entry.status === 'interrupted') {
      progress.set(target, {
        requestId: entry.requestId,
        ...(entry.label === undefined ? {} : { label: entry.label }),
        kind: entry.kind,
        phase: entry.status,
        slow: snapshot.serverNow - entry.startedAt > 15_000,
      });
      continue;
    }
    if (entry.status === 'failed') terminal.set(target, 'failed');
    if (entry.status === 'unconfirmed') terminal.set(target, 'unconfirmed');
    if (entry.status === 'cancelled') terminal.set(target, 'cancelled');
    if (entry.status === 'overridden') terminal.set(target, 'overridden');
    if (entry.status === 'succeeded') terminal.set(target, entry.result === 'removed' ? 'removed' : 'succeeded');
  }
  for (const record of snapshot.restartRequired) {
    if (progress.has(record.target)) continue;
    const existing = terminal.get(record.target);
    if (existing === 'failed' || existing === 'unconfirmed' || existing === 'probe-timeout' || existing === 'unknown' || existing === 'absent' || existing === 'removed') continue;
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
    if (progress.has(target) || terminal.has(target)) continue;
    if (read.status === 'running') {
      progress.set(target, {
        requestId: read.requestId ?? read.readId,
        kind: 'checking',
        phase: 'checking',
        slow: snapshot.serverNow - read.startedAt > 15_000,
      });
    }
    if (read.status === 'completed' && read.outcome === 'unchecked' && clientFacts.lastConclusions?.has(target) !== true) {
      terminal.set(target, 'unknown');
    }
    if (read.status === 'failed') terminal.set(target, 'probe-timeout');
    if (read.status === 'interrupted') {
      progress.set(target, {
        requestId: read.requestId ?? read.readId,
        kind: 'checking',
        phase: 'checking',
        slow: false,
      });
    }
  }
  const inProgress = rows.filter((row) => progress.has(targetIdOfRow(row)));
  const rest = rows.filter((row) => !progress.has(targetIdOfRow(row)));
  const sections: MarketSection[] = [
    ...(inProgress.length === 0 ? [] : [{ id: 'in-progress' as const, titleKey: 'panels.market.inProgress', rows: inProgress }]),
    ...marketSections(rest),
  ];
  const staleRead = snapshot.reads.some(
    (read) =>
      read.status === 'completed' &&
      (read.purpose === 'global' || read.purpose === 'verification') &&
      read.concludedAt !== undefined &&
      read.concludedAt < clientFacts.clientSessionStartedAt,
  );
  const notice =
    snapshot.journalError === undefined
      ? clientFacts.snapshotError === undefined
        ? null
        : { kind: 'snapshot-error' as const, text: clientFacts.snapshotError, action: 'retry' as const }
      : { kind: 'journal-error' as const, text: snapshot.journalError, action: 'repair' as const };
  const badge: PanelHint | null = badgeOfRows(rows, terminal, notice);
  return {
    marketRows: rows,
    self: rows.find((row) => row.workbench === true),
    installedList: rows.filter((row) => row.state === 'installed' || row.state === 'inactive'),
    pluginList: rows.filter((row) => row.plugin === true),
    sharedRows: shared,
    inProgress,
    sections,
    configRows: rows.filter(
      (row) => row.plugin !== true && row.workbench !== true && row.state !== 'missing',
    ),
    unitUsable: new Map(
      Object.entries(snapshot.facts.capabilities ?? {}).map(([unit, capability]) => [
        unit,
        capability.status === 'ok' || capability.status === 'degraded',
      ]),
    ),
    progress,
    terminal,
    failures: [],
    notice,
    readFailure: null,
    unreadable: undefined,
    badge,
    readRequest: staleRead ? { reason: 'f5', scope: { mode: 'all' } } : null,
    revision: snapshot.revision,
    epoch: snapshot.epoch,
  };
}


