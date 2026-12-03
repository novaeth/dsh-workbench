import { randomUUID } from 'node:crypto';
import { now } from '@dsh-workbench/shared/host';
import type {
  ActivityEntry,
  ActivityKind,
  LandingKind,
  MarketSnapshot,
  MarketSnapshotFacts,
  ReadEntry,
  ReadReason,
  ReadScope,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export interface JournalStart {
  readonly requestId: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
  readonly startedAt?: number;
  readonly status?: 'queued' | 'working';
}

export interface JournalIntent {
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
}

function targetOf(request: { readonly unit?: string; readonly id?: string; readonly spec?: string; readonly name?: string }): string {
  if (request.unit !== undefined && request.unit !== '') return `unit:${request.unit}`;
  if (request.id !== undefined && request.id !== '') return `shared:lib:${request.id}`;
  if (request.spec !== undefined && request.spec !== '') return `spec:${request.spec}`;
  if (request.name !== undefined && request.name !== '') return `plugin:${request.name}`;
  return 'workbench:self';
}

export function journalIntentOf(request: {
  readonly action: string;
  readonly unit?: string;
  readonly id?: string;
  readonly spec?: string;
  readonly name?: string;
  readonly requestId?: string;
}): JournalIntent | null {
  if (request.action === 'cancel-install') return null;
  const target = request.action === 'update-workbench' || request.action === 'migrate-workbench'
    ? 'workbench:self'
    : request.action === 'update-dependency'
      ? `shared:lib:${request.id ?? ''}`
      : targetOf(request);
  if (request.action === 'install-bundle') return { target, kind: 'installing', landing: 'roster' };
  if (request.action === 'install-version') return { target, kind: 'installing', landing: 'version' };
  if (request.action === 'update-bundle' || request.action === 'update' || request.action === 'update-plugin' || request.action === 'update-workbench') {
    return { target, kind: 'updating', landing: request.action === 'update-plugin' ? 'plugin' : request.action === 'update-workbench' ? 'workbench' : 'version' };
  }
  if (request.action === 'update-dependency') return { target, kind: 'updating-deps', landing: 'dependency' };
  if (request.action === 'uninstall' || request.action === 'remove-bundle' || request.action === 'uninstall-plugin') {
    return { target, kind: 'removing', landing: request.action === 'uninstall-plugin' ? 'plugin' : 'removal' };
  }
  if (request.action === 'migrate-workbench') return { target, kind: 'migrating', landing: 'migration' };
  if (request.action === 'dismiss-followup') return { target, kind: 'dismissing', landing: 'none' };
  return { target, kind: 'installing', landing: 'roster' };
}

export function restartKindOf(target: string): 'module' | 'plugin' | 'shared' {
  if (target.startsWith('plugin:')) return 'plugin';
  if (target.startsWith('shared:')) return 'shared';
  return 'module';
}

export interface LandingRead {
  readonly readId: string;
  readonly target: string;
  readonly requestId: string;
}

export interface JournalReadStart {
  readonly readId: string;
  readonly requestId?: string;
  readonly purpose: 'global' | 'landing' | 'verification';
  readonly scope: ReadScope;
  readonly startedAt?: number;
}

interface PersistedJournal {
  readonly revision: number;
  readonly epoch: string;
  readonly activity: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restartRequired: readonly RestartRequired[];
}

export class MarketJournal {
  private revision = 0;
  private epoch = 'e0';
  private activity: ActivityEntry[] = [];
  private reads: ReadEntry[] = [];
  private restart: RestartRequired[] = [];
  private unreadable: string | undefined;
  private readonly listeners = new Set<() => void>();

  begin(input: JournalStart): void {
    const at = input.startedAt ?? now();
    this.activity = [
      ...this.activity,
      {
        requestId: input.requestId,
        target: input.target,
        kind: input.kind,
        status: input.status ?? 'working',
        landing: input.landing,
        startedAt: at,
        ...(input.label === undefined ? {} : { label: input.label }),
      },
    ];
    this.bump();
  }

  landing(requestId: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'awaiting-landing' }));
  }

  rekey(requestId: string, target: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, target }));
  }

  landed(requestId: string, result: 'installed' | 'removed'): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'succeeded', result }));
  }

  fail(requestId: string, failure?: string, reason?: ReadReason): void {
    this.activity = this.activity.map((entry) =>
      entry.requestId === requestId
        ? {
            ...entry,
            status: 'failed',
            ...(failure === undefined ? {} : { failure }),
            ...(reason === undefined ? {} : { reason }),
          }
        : entry,
    );
    this.bump();
  }

  cancel(requestId: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'cancelled' }));
  }

  readStart(input: JournalReadStart): void {
    this.reads = [
      ...this.reads,
      {
        readId: input.readId,
        ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
        purpose: input.purpose,
        scope: input.scope,
        status: 'running',
        startedAt: input.startedAt ?? now(),
      } as ReadEntry,
    ];
    this.bump();
  }

  beginLandingReads(): readonly LandingRead[] {
    const running = new Set(
      this.reads
        .filter((read) => read.purpose === 'landing' && read.status === 'running')
        .flatMap((read) => (read.scope.mode === 'targets' ? read.scope.targets : [])),
    );
    const opened: LandingRead[] = [];
    for (const activity of this.activity) {
      if (activity.status !== 'awaiting-landing' || running.has(activity.target)) continue;
      const readId = randomUUID();
      this.readStart({ readId, requestId: activity.requestId, purpose: 'landing', scope: { mode: 'targets', targets: [activity.target] } });
      opened.push({ readId, target: activity.target, requestId: activity.requestId });
    }
    return opened;
  }

  completeLandingReads(reads: readonly LandingRead[], present: ReadonlySet<string>): void {
    const landed = new Map<string, 'installed' | 'removed'>();
    for (const read of reads) {
      const entry = this.activity.find((one) => one.requestId === read.requestId);
      const removing = entry?.kind === 'removing';
      const hit = removing ? !present.has(read.target) : present.has(read.target);
      this.readComplete(read.readId, hit ? 'landed' : 'not-landed');
      if (hit) landed.set(read.requestId, removing ? 'removed' : 'installed');
    }
    this.activity = this.activity.map((entry) => {
      const result = landed.get(entry.requestId);
      return result !== undefined && entry.status === 'awaiting-landing'
        ? { ...entry, status: 'succeeded', result }
        : entry;
    });
    this.bump();
  }

  confirmTarget(target: string, installed: boolean): void {
    if (installed) this.clearRestart(target);
    const entry = [...this.activity]
      .reverse()
      .find((one) => one.target === target && (one.status === 'awaiting-landing' || one.status === 'interrupted'));
    if (entry === undefined) return;
    const removing = entry.kind === 'removing';
    const hit = removing ? !installed : installed;
    if (hit) {
      this.landed(entry.requestId, removing ? 'removed' : 'installed');
      return;
    }
    this.fail(entry.requestId, 'not-installed');
  }

  failLandingReads(reads: readonly LandingRead[], reason: ReadReason): void {
    for (const read of reads) this.readFailed(read.readId, reason);
  }

  timeoutRunning(targets: readonly string[] = []): void {
    const wanted = new Set(targets);
    const hit = (read: ReadEntry): boolean => {
      if (wanted.size === 0) return true;
      return read.scope.mode === 'all' || read.scope.targets.some((target) => wanted.has(target));
    };
    this.reads = this.reads.map((read) =>
      read.status === 'running' && hit(read) ? ({ ...read, status: 'failed', reason: 'timeout' } as ReadEntry) : read,
    );
    this.bump();
  }

  readComplete(
    readId: string,
    outcome: 'concluded' | 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked',
    at = now(),
  ): void {
    this.reads = this.reads.map((read) =>
      read.readId === readId && read.status === 'running'
        ? ({ ...read, status: 'completed', outcome, concludedAt: at } as ReadEntry)
        : read,
    );
    this.bump();
  }

  readFailed(readId: string, reason: ReadReason): void {
    this.reads = this.reads.map((read) =>
      read.readId === readId && (read.status === 'running' || read.status === 'completed')
        ? ({ ...read, status: 'failed', reason } as ReadEntry)
        : read,
    );
    this.bump();
  }

  interrupt(): void {
    this.epoch = `e${Number(this.epoch.slice(1)) + 1}`;
    this.activity = this.activity.map((entry) =>
      entry.status === 'working' || entry.status === 'awaiting-landing' || entry.status === 'queued'
        ? { ...entry, status: 'interrupted' }
        : entry,
    );
    this.reads = this.reads.map((read) =>
      read.status === 'running' ? { ...read, status: 'interrupted' } : read,
    );
    this.restart = this.restart.map((record) =>
      record.state === 'pending' ? { ...record, state: 'confirming' } : record,
    );
    this.bump();
  }

  restartRequired(input: {
    readonly target: string;
    readonly kind: 'module' | 'plugin' | 'shared';
    readonly requestId: string;
    readonly reason: 'applied' | 'interrupted' | 'unknown';
    readonly version?: string;
    readonly beforeVersion?: string;
    readonly since?: number;
  }): void {
    if (this.restart.some((record) => record.target === input.target)) return;
    this.restart = [
      ...this.restart,
      {
        target: input.target,
        kind: input.kind,
        state: 'pending',
        requestId: input.requestId,
        reason: input.reason,
        since: input.since ?? now(),
        ...(input.version === undefined ? {} : { version: input.version }),
        ...(input.beforeVersion === undefined ? {} : { beforeVersion: input.beforeVersion }),
      },
    ];
    this.bump();
  }

  clearRestart(target: string): void {
    this.restart = this.restart.filter((record) => record.target !== target);
    this.bump();
  }

  markUnreadable(reason: string): void {
    this.unreadable = reason;
    this.bump();
  }

  snapshot(facts: MarketSnapshotFacts, serverNow = now()): MarketSnapshot {
    return {
      revision: this.revision,
      epoch: this.epoch,
      serverNow,
      facts,
      activity: this.activity,
      reads: this.reads,
      restartRequired: this.restart,
      ...(this.unreadable === undefined ? {} : { journalError: this.unreadable }),
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  serialize(): string {
    const value: PersistedJournal = {
      revision: this.revision,
      epoch: this.epoch,
      activity: this.activity,
      reads: this.reads,
      restartRequired: this.restart,
    };
    return JSON.stringify(value);
  }

  restore(text: string): void {
    const value = JSON.parse(text) as Partial<PersistedJournal>;
    this.revision = typeof value.revision === 'number' ? value.revision : 0;
    this.epoch = typeof value.epoch === 'string' ? value.epoch : 'e0';
    this.activity = Array.isArray(value.activity) ? value.activity : [];
    this.reads = Array.isArray(value.reads) ? value.reads : [];
    this.restart = Array.isArray(value.restartRequired) ? value.restartRequired : [];
    this.bump();
  }

  private patchActivity(
    requestId: string,
    patch: (entry: ActivityEntry) => ActivityEntry,
  ): void {
    this.activity = this.activity.map((entry) => (entry.requestId === requestId ? patch(entry) : entry));
    this.bump();
  }

  private bump(): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

export function emptyMarketFacts(): MarketSnapshotFacts {
  return {
    installed: [],
    versions: [],
    plugins: [],
    workbenchVersion: null,
    selfUpdate: null,
    capabilities: null,
  };
}
