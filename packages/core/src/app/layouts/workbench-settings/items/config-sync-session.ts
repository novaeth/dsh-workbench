import type { ApiError, ApiResponse, WriteOutcome } from '@dsh-workbench/shared';
import type {
  ConfigSyncApplied,
  ConfigSyncRow,
  ConfigSyncSnapshot,
} from '@dsh-workbench/shared/contract/protocol/config-sync';
import { createLatestRead } from '@/shared/hooks/data/read-request';
import { armTimer, cancelTimer, createSnapshotChannel, createTimerSlot } from '@/kernel/client/store-kit';

const AUTO_RETRY_MS = 1200;

export interface ConfigSyncSessionTimers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface ConfigSyncSessionDeps {
  readonly read: (source: string, signal: AbortSignal) => Promise<ApiResponse<ConfigSyncSnapshot>>;
  readonly write: (body: Record<string, unknown>) => Promise<WriteOutcome<ConfigSyncApplied>>;
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly timers: ConfigSyncSessionTimers;
}

export interface ConfigSyncBroken {
  readonly path: string;
  readonly reason: string;
}

export type ConfigSyncSessionPhase = 'idle' | 'loading' | 'ready' | 'error';

export interface ConfigSyncSessionSnapshot {
  readonly phase: ConfigSyncSessionPhase;
  readonly value: ConfigSyncSnapshot | undefined;
  readonly error: ApiError | null;
  readonly source: string;
  readonly picked: readonly string[];
  readonly chosen: readonly ConfigSyncRow[];
  readonly canApply: boolean;
  readonly broken: ConfigSyncBroken | null;
  readonly applied: ConfigSyncApplied | null;
  readonly writing: boolean;
  readonly writeFailed: string | null;
}

export interface ConfigSyncSession {
  setOpen(open: boolean): void;
  selectSource(name: string): void;
  toggle(key: string, next: boolean): void;
  apply(): void;
  retry(): void;
  snapshot(): ConfigSyncSessionSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

interface PickedKeys {
  readonly at: string;
  readonly keys: readonly string[];
}

function signatureOf(value: ConfigSyncSnapshot | undefined, revision: number): string {
  const rows = value?.rows ?? [];
  return `${value?.source ?? ''}|${String(revision)}|${rows
    .map((row) => `${row.key}:${row.state}:${row.missing.join('+')}`)
    .join(',')}`;
}

function selectionOf(input: {
  readonly rows: readonly ConfigSyncRow[];
  readonly picks: PickedKeys | null;
  readonly signature: string;
}): {
  readonly picked: readonly string[];
  readonly chosen: readonly ConfigSyncRow[];
  readonly canApply: boolean;
} {
  const defaults = input.rows.filter((row) => row.state === 'new').map((row) => row.key);
  const picked = input.picks !== null && input.picks.at === input.signature ? input.picks.keys : defaults;
  const chosen = input.rows.filter((row) => picked.includes(row.key));
  return { picked, chosen, canApply: chosen.length > 0 };
}

function brokenOf(value: ConfigSyncSnapshot): ConfigSyncBroken | null {
  if (value.profiles.length === 0 || value.reason === undefined || value.unreadablePath === undefined) return null;
  return { path: value.unreadablePath, reason: value.reason };
}

export function createConfigSyncSession(deps: ConfigSyncSessionDeps): ConfigSyncSession {
  const retryTimer = createTimerSlot();
  const latest = createLatestRead<ConfigSyncSnapshot>();
  let open = false;
  let disposed = false;
  let source = '';
  let revision = 0;
  let guard = 0;
  let picks: PickedKeys | null = null;
  let applied: ConfigSyncApplied | null = null;
  let value: ConfigSyncSnapshot | undefined;
  let error: ApiError | null = null;
  let loading = false;
  let writing = false;
  let writeFailed: string | null = null;

  const phaseNow = (): ConfigSyncSessionPhase => {
    if (!open) return 'idle';
    if (loading) return 'loading';
    if (value !== undefined) return 'ready';
    if (error !== null) return 'error';
    return 'idle';
  };

  let brokenFor: ConfigSyncSnapshot | undefined;
  let brokenValue: ConfigSyncBroken | null = null;

  const brokenOfValue = (current: ConfigSyncSnapshot): ConfigSyncBroken | null => {
    if (brokenFor !== current) {
      brokenFor = current;
      brokenValue = brokenOf(current);
    }
    return brokenValue;
  };

  const snapshotNow = (): ConfigSyncSessionSnapshot => {
    const phase = phaseNow();
    const current = phase === 'ready' ? value : undefined;
    const selection = selectionOf({
      rows: current?.rows ?? [],
      picks,
      signature: signatureOf(current, revision),
    });
    return {
      phase,
      value: current,
      error: phase === 'error' ? error : null,
      source,
      picked: selection.picked,
      chosen: selection.chosen,
      canApply: selection.canApply,
      broken: current === undefined ? null : brokenOfValue(current),
      applied,
      writing,
      writeFailed,
    };
  };

  const channel = createSnapshotChannel(snapshotNow);
  const publish = channel.publish;

  const armRetry = (): void => {
    if (disposed || !open || guard > 0 || value !== undefined || error === null) return;
    cancelTimer(retryTimer, deps.timers.clearTimeout);
    armTimer(retryTimer, deps.timers.setTimeout, AUTO_RETRY_MS, () => {
      if (disposed || !open || guard > 0 || value !== undefined || error === null) return;
      guard += 1;
      revision += 1;
      readNow(false);
    });
  };

  const readNow = (dropValue: boolean): void => {
    cancelTimer(retryTimer, deps.timers.clearTimeout);
    if (dropValue) {
      value = undefined;
    }
    error = null;
    loading = true;
    publish();
    void latest.run((signal) => deps.read(source, signal)).then((outcome) => {
      if (disposed || outcome.kind === 'aborted' || outcome.kind === 'empty') return;
      loading = false;
      if (outcome.kind === 'ok') {
        value = outcome.value;
        error = null;
        publish();
        return;
      }
      error = outcome.error;
      publish();
      armRetry();
    });
  };

  const rereadOrPick = (next?: string): void => {
    applied = null;
    picks = null;
    guard = 0;
    if (next !== undefined && next !== source) {
      source = next;
      readNow(true);
      return;
    }
    if (next !== undefined) {
      publish();
      return;
    }
    revision += 1;
    readNow(false);
  };

  const offFact = deps.subscribeFact(() => {
    if (disposed || !open) return;
    readNow(false);
  });

  return {
    setOpen(next) {
      if (disposed || open === next) return;
      open = next;
      if (!open) {
        latest.cancel();
        cancelTimer(retryTimer, deps.timers.clearTimeout);
        loading = false;
        value = undefined;
        error = null;
        publish();
        return;
      }
      readNow(true);
    },
    selectSource(name) {
      if (disposed) return;
      rereadOrPick(name);
    },
    toggle(key, next) {
      if (disposed) return;
      const current = snapshotNow();
      const rest = current.picked.filter((item) => item !== key);
      picks = { at: signatureOf(current.value, revision), keys: next ? [...rest, key] : rest };
      publish();
    },
    apply() {
      if (disposed) return;
      const current = snapshotNow();
      if (current.value === undefined || !current.canApply) return;
      applied = null;
      writing = true;
      writeFailed = null;
      publish();
      const overwrite = current.chosen.filter((row) => row.state === 'differs').map((row) => row.key);
      void deps
        .write({
          source: current.value.source,
          keys: current.chosen.map((row) => row.key),
          overwrite,
        })
        .then((outcome) => {
          if (disposed) return;
          writing = false;
          if (!outcome.ok) {
            writeFailed = outcome.message;
            publish();
            return;
          }
          applied = outcome.value;
          publish();
          revision += 1;
          readNow(false);
        });
    },
    retry() {
      if (disposed) return;
      rereadOrPick();
    },
    snapshot: channel.snapshot,
    subscribe: channel.subscribe,
    dispose() {
      if (disposed) return;
      disposed = true;
      latest.cancel();
      cancelTimer(retryTimer, deps.timers.clearTimeout);
      offFact();
      channel.clear();
    },
  };
}