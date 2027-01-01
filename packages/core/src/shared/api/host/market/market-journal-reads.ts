import { randomUUID } from 'node:crypto';
import { optionalOf } from '@dsh-workbench/shared/host-internal/runtime';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  ProgressReport,
  ReadEntry,
  ReadReason,
  ReadScope,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { stripProgress, type JournalBumpReason } from './market-journal-activity';

export type ReadOutcome = 'concluded' | 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked';

export interface TrackedRead<T> {
  readonly outcome: ReadOutcome;
  readonly value: T;
}

export interface TrackSpec {
  readonly purpose: 'global' | 'landing' | 'verification' | 'check';
  readonly scope: ReadScope;
  readonly requestId?: string;
  readonly progress?: ProgressReport;
  readonly failure?: ReadReason;
}

export type ReadProgressReport = (progress: ProgressReport) => void;

export function shownReads(reads: readonly ReadEntry[]): readonly ReadEntry[] {
  return reads.map((read) => (read.status === 'running' || read.purpose === 'check' ? read : stripProgress(read)));
}

function isPromiseLike<T>(value: TrackedRead<T> | Promise<TrackedRead<T>>): value is Promise<TrackedRead<T>> {
  return typeof (value as Promise<TrackedRead<T>>).then === 'function';
}

export interface ReadTrackerDeps {
  bump(reason?: JournalBumpReason): void;
}

export interface ReadTracker {
  track<T>(
    spec: TrackSpec,
    work: (report: ReadProgressReport) => TrackedRead<T> | Promise<TrackedRead<T>>,
  ): T | Promise<T>;
  list(): readonly ReadEntry[];
  replace(reads: readonly ReadEntry[]): void;
  interrupt(): void;
}

export function createReadTracker(deps: ReadTrackerDeps): ReadTracker {
  let trackedReads: ReadEntry[] = [];

  function readProgress(readId: string, progress: ProgressReport): void {
    const read = trackedReads.find((one) => one.readId === readId);
    if (read === undefined || read.status !== 'running') return;
    trackedReads = trackedReads.map((one) => (one.readId === readId ? { ...one, progress } : one));
    deps.bump('progress');
  }

  function readStart(readId: string, spec: TrackSpec): void {
    trackedReads = [
      ...trackedReads,
      {
        readId,
        purpose: spec.purpose,
        scope: spec.scope,
        status: 'running',
        startedAt: now(),
        ...optionalOf('requestId', spec.requestId),
        ...optionalOf('progress', spec.progress),
      } as ReadEntry,
    ];
    deps.bump();
  }

  function readComplete(readId: string, outcome: ReadOutcome, at = now()): void {
    trackedReads = trackedReads.map((read) =>
      read.readId === readId && read.status === 'running'
        ? ({ ...read, status: 'completed', outcome, concludedAt: at } as ReadEntry)
        : read,
    );
    deps.bump();
  }

  function readFailed(readId: string, reason: ReadReason): void {
    trackedReads = trackedReads.map((read) =>
      read.readId === readId && (read.status === 'running' || read.status === 'completed')
        ? ({ ...read, status: 'failed', reason } as ReadEntry)
        : read,
    );
    deps.bump();
  }

  return {
    list: () => trackedReads,
    replace(reads) {
      trackedReads = [...reads];
    },
    interrupt() {
      trackedReads = trackedReads.map((read) =>
        read.status === 'running' ? { ...read, status: 'interrupted' } : read,
      );
    },
    track<T>(
      spec: TrackSpec,
      work: (report: ReadProgressReport) => TrackedRead<T> | Promise<TrackedRead<T>>,
    ): T | Promise<T> {
      const readId = randomUUID();
      readStart(readId, spec);
      const report: ReadProgressReport = (progress) => readProgress(readId, progress);
      const failure = spec.failure ?? 'unknown';
      let settled: TrackedRead<T> | Promise<TrackedRead<T>>;
      try {
        settled = work(report);
      } catch (error) {
        readFailed(readId, failure);
        throw error;
      }
      if (isPromiseLike(settled)) {
        return settled.then(
          (done) => {
            readComplete(readId, done.outcome);
            return done.value;
          },
          (error: unknown) => {
            readFailed(readId, failure);
            throw error;
          },
        );
      }
      readComplete(readId, settled.outcome);
      return settled.value;
    },
  };
}
