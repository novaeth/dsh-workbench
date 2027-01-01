import type {
  ActivityEntry,
  MarketSnapshotFacts,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { progressStepOf } from '../display/market-display-helpers';
import { depSettledOf } from '../failure/market-failure-latest';
import { awaitingVerificationOf } from '../market-state/market-awaiting';
import { terminalOfEntry } from '../market-state/market-terminal';
import { originTargetOf, specTargetOwnedBy, targetKindOf } from '../market-state/market-target';
import { newestEntryOf } from './market-latest-activity';
import type { ClientFacts, MarketProgress, MarketProgressPhase, TerminalState } from './market-display-types';
import type { MarketRow } from './market-row-types';
import { WORKBENCH_ROW_ID } from './market-workbench-row';

export interface TargetDisplay {
  readonly progress?: MarketProgress | undefined;
  readonly terminal?: TerminalState | undefined;
  readonly at?: number | undefined;
}

export interface TargetDisplayFacts {
  readonly client: ClientFacts;
  readonly market: MarketSnapshotFacts;
}

export interface TargetDisplayInput {
  readonly target: string;
  readonly pkg?: string | undefined;
  readonly row?: MarketRow | undefined;
  readonly activities: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restarts: readonly RestartRequired[];
  readonly facts: TargetDisplayFacts;
  readonly serverNow: number;
}

const SETTLED_TERMINALS: ReadonlySet<TerminalState> = new Set([
  'failed',
  'unconfirmed',
  'probe-timeout',
  'unknown',
  'absent',
  'removed',
]);

function readTargetsOf(read: ReadEntry, client: ClientFacts): readonly string[] {
  return read.scope.mode === 'targets' ? read.scope.targets : client.rowTargets === undefined ? [] : [...client.rowTargets];
}

function phaseProgressOf(entry: ActivityEntry, phase: MarketProgressPhase, serverNow: number): MarketProgress {
  return {
    ...(entry.label === undefined ? {} : { label: entry.label }),
    requestId: entry.requestId,
    kind: entry.kind,
    phase,
    slow: serverNow - entry.startedAt > 15_000,
    ...(entry.progress === undefined ? {} : { step: progressStepOf(entry) }),
  };
}

function checkingProgressOf(read: ReadEntry, slow: boolean): MarketProgress {
  return {
    requestId: read.requestId ?? read.readId,
    kind: 'checking',
    phase: 'checking',
    slow,
  };
}

interface TargetState {
  progress: MarketProgress | undefined;
  terminal: TerminalState | undefined;
  at: number | undefined;
}

function applyActivity(state: TargetState, input: TargetDisplayInput, entry: ActivityEntry): void {
  const origin = originTargetOf(entry);
  const primary = entry.target === input.target;
  const alias = !primary && origin !== undefined && origin === input.target;
  if (!primary && !alias) return;
  const status = entry.status;
  if (status === 'working' || status === 'awaiting-landing' || status === 'queued' || status === 'interrupted') {
    state.progress = phaseProgressOf(entry, status, input.serverNow);
    return;
  }
  if (status === 'failed' && depSettledOf(input.facts.market.capabilities, entry.target)) return;
  if (awaitingVerificationOf(input.reads, entry, [entry.target, origin])) {
    if (primary) {
      state.progress = { requestId: entry.requestId, kind: entry.kind, phase: 'confirming', slow: false };
    }
    return;
  }
  const terminal = terminalOfEntry(entry);
  if (terminal === undefined) return;
  state.terminal = terminal;
  state.at = entry.startedAt;
}

function applySpecBackfill(state: TargetState, input: TargetDisplayInput): void {
  const row = input.row;
  if (row === undefined || row.kind === 'plugin' || row.kind === 'workbench') return;
  if (targetKindOf(input.target) !== 'unit') return;
  const spec = newestEntryOf(input.activities, (entry) => specTargetOwnedBy(entry.target, row.pkg));
  if (spec === undefined) return;
  const direct = input.activities.find((entry) => entry.target === input.target);
  if (direct !== undefined && direct.startedAt > spec.startedAt) return;
  const terminal = terminalOfEntry(spec);
  if (terminal === undefined) {
    state.terminal = undefined;
    state.at = undefined;
    return;
  }
  state.terminal = terminal;
  state.at = spec.startedAt;
}

function applyWorkbenchHold(state: TargetState, input: TargetDisplayInput): void {
  if (input.target !== WORKBENCH_ROW_ID) return;
  const row = input.row;
  const inFlight = row?.kind === 'workbench' && row.selfUpdateProgress !== undefined;
  const own = input.activities.find((entry) => entry.target === input.target);
  const landedState = input.facts.market.selfUpdate?.state;
  const landed = landedState === 'ok' || landedState === 'pending-restart';
  const ownedByUpdate = own === undefined || own.kind === 'updating';
  if (!inFlight) {
    if (landed && ownedByUpdate) state.progress = undefined;
    return;
  }
  state.terminal = undefined;
  state.at = undefined;
  if (state.progress !== undefined) return;
  state.progress = {
    requestId: own?.requestId ?? WORKBENCH_ROW_ID,
    kind: 'updating',
    phase: 'awaiting-landing',
    slow: false,
  };
}

function applyRestarts(state: TargetState, input: TargetDisplayInput): void {
  for (const record of input.restarts) {
    if (state.progress !== undefined) continue;
    if (state.terminal !== undefined && SETTLED_TERMINALS.has(state.terminal)) continue;
    if (record.state === 'pending') state.terminal = 'restart-required';
    if (record.state === 'confirming') {
      state.terminal = undefined;
      state.progress = { requestId: record.requestId, kind: 'installing', phase: 'confirming', slow: false };
    }
  }
}

function applyLandingReads(state: TargetState, input: TargetDisplayInput): void {
  const own = input.activities.find((entry) => entry.target === input.target);
  for (const read of input.reads) {
    if (read.purpose !== 'landing' || read.status !== 'failed') continue;
    if (!readTargetsOf(read, input.facts.client).includes(input.target)) continue;
    if (own === undefined || own.requestId !== read.requestId) continue;
    if (own.status !== 'awaiting-landing' && own.status !== 'interrupted') continue;
    state.progress = undefined;
    state.terminal = 'failed';
  }
}

function latestDisplayReadOf(input: TargetDisplayInput): ReadEntry | undefined {
  let newest: ReadEntry | undefined;
  for (const read of input.reads) {
    if (read.purpose !== 'global' && read.purpose !== 'verification') continue;
    if (!readTargetsOf(read, input.facts.client).includes(input.target)) continue;
    if (newest === undefined || read.startedAt > newest.startedAt) newest = read;
  }
  return newest;
}

function applyDisplayRead(state: TargetState, input: TargetDisplayInput): void {
  const read = latestDisplayReadOf(input);
  if (read === undefined) return;
  const client = input.facts.client;
  const stale =
    read.status === 'completed' &&
    read.concludedAt !== undefined &&
    read.concludedAt < client.clientSessionStartedAt;
  if (stale) {
    if (state.progress !== undefined) return;
    if (state.terminal !== 'failed' && state.terminal !== 'unconfirmed') {
      state.progress = undefined;
      if (client.lastConclusions?.has(input.target) !== true) state.terminal = 'unknown';
    }
    return;
  }
  if (read.status === 'failed') {
    if (state.terminal !== 'failed' && state.terminal !== 'unconfirmed') {
      state.progress = undefined;
      state.terminal = read.purpose === 'landing' ? 'failed' : 'probe-timeout';
    }
    return;
  }
  if (read.status === 'completed' && read.purpose === 'verification') {
    if (state.progress !== undefined && state.progress.phase !== 'interrupted') return;
    if (state.terminal !== undefined) return;
    state.progress = undefined;
    const own = input.activities.find((entry) => entry.target === input.target);
    const removing = own?.kind === 'removing';
    if (read.outcome === 'confirmed') state.terminal = removing ? 'removed' : 'succeeded';
    else if (read.outcome === 'not-installed') state.terminal = removing ? 'removed' : 'failed';
    else state.terminal = 'unknown';
    return;
  }
  if (state.progress !== undefined || state.terminal !== undefined) return;
  const row = input.row;
  const unknownRow = row !== undefined && (row.state === 'unknown' || row.state === 'unchecked');
  if (read.status === 'running' && unknownRow) {
    state.progress = checkingProgressOf(read, input.serverNow - read.startedAt > 15_000);
  }
  if (read.status === 'interrupted') {
    state.progress = checkingProgressOf(read, false);
  }
}

function isMainRow(row: MarketRow | undefined): row is MarketRow {
  return row !== undefined && row.kind !== 'plugin' && row.kind !== 'workbench';
}

function specProgressOf(input: TargetDisplayInput, entry: ActivityEntry): MarketProgress | undefined {
  if (targetKindOf(entry.target) !== 'spec') return undefined;
  const status = entry.status;
  if (status === 'working' || status === 'awaiting-landing' || status === 'queued' || status === 'interrupted') {
    return phaseProgressOf(entry, status, input.serverNow);
  }
  if (awaitingVerificationOf(input.reads, entry, [entry.target, originTargetOf(entry)])) {
    return { requestId: entry.requestId, kind: entry.kind, phase: 'confirming', slow: false };
  }
  return undefined;
}

function applySpecAlias(state: TargetState, input: TargetDisplayInput): void {
  if (state.progress !== undefined) return;
  if (!isMainRow(input.row)) return;
  if (state.terminal === 'removed' && input.row.version?.installed !== undefined) return;
  const pkg = input.pkg ?? input.row.pkg;
  if (pkg === undefined) return;
  for (const entry of input.activities) {
    if (!specTargetOwnedBy(entry.target, pkg)) continue;
    const progress = specProgressOf(input, entry);
    if (progress !== undefined) {
      state.progress = progress;
      return;
    }
  }
}

export function targetDisplayOf(input: TargetDisplayInput): TargetDisplay {
  const state: TargetState = { progress: undefined, terminal: undefined, at: undefined };
  for (const entry of input.activities) applyActivity(state, input, entry);
  applySpecBackfill(state, input);
  applyWorkbenchHold(state, input);
  applyRestarts(state, input);
  applyLandingReads(state, input);
  applyDisplayRead(state, input);
  applySpecAlias(state, input);
  return {
    ...(state.progress === undefined ? {} : { progress: state.progress }),
    ...(state.terminal === undefined ? {} : { terminal: state.terminal }),
    ...(state.at === undefined ? {} : { at: state.at }),
  };
}