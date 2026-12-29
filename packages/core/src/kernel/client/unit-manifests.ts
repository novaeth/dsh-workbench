import type { UnitManifest } from '@dsh-workbench/shared';

export interface ManifestReadProblem {
  readonly kind: 'timeout' | 'error';
  readonly message: string;
}

export interface UnitManifestsSnapshot {
  readonly manifests: readonly UnitManifest[];
  readonly installable: ReadonlySet<string> | null;
  readonly settled: boolean;
  readonly problem: ManifestReadProblem | null;
}

export interface UnitManifestsTimers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface UnitManifestsResponse {
  readonly ok?: boolean;
  readonly manifests?: readonly UnitManifest[];
  readonly installable?: readonly string[];
  readonly error?: unknown;
}

export interface UnitManifestsOptions {
  readonly readManifests: (signal: AbortSignal) => Promise<UnitManifestsResponse>;
  readonly subscribe?: ((listener: () => void) => () => void) | undefined;
  readonly timeoutMs?: number | undefined;
  readonly failureText: (response: unknown) => string;
  readonly timeoutText: (timeoutMs: number) => string;
  readonly timers?: UnitManifestsTimers | undefined;
}

export interface UnitManifests {
  snapshot(): UnitManifestsSnapshot;
  subscribe(listener: () => void): () => void;
  refresh(): void;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function signatureOf(manifests: readonly UnitManifest[]): string {
  return JSON.stringify(manifests);
}

function installableSignatureOf(installable: ReadonlySet<string> | null): string | null {
  return installable === null ? null : [...installable].sort().join('\u0000');
}

function sameSnapshot(left: UnitManifestsSnapshot, right: UnitManifestsSnapshot): boolean {
  return (
    left.settled === right.settled &&
    left.problem?.kind === right.problem?.kind &&
    left.problem?.message === right.problem?.message &&
    installableSignatureOf(left.installable) === installableSignatureOf(right.installable) &&
    signatureOf(left.manifests) === signatureOf(right.manifests)
  );
}

export function createUnitManifests(options: UnitManifestsOptions): UnitManifests {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timers: UnitManifestsTimers =
    options.timers ?? {
      setTimeout: (run, ms) => setTimeout(run, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
  const listeners = new Set<() => void>();
  let snapshot: UnitManifestsSnapshot = {
    manifests: [],
    installable: null,
    settled: false,
    problem: null,
  };
  let inFlight = false;
  let queued = false;
  let watching = false;

  function publish(next: UnitManifestsSnapshot): void {
    if (sameSnapshot(snapshot, next)) return;
    snapshot = next;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.warn(`[dsh-workbench] 模块清单订阅者报错（不影响其它订阅者）：${String(error)}`);
      }
    }
  }

  function reportProblem(problem: ManifestReadProblem): void {
    publish({ ...snapshot, settled: true, problem });
  }

  function publishManifests(
    manifests: readonly UnitManifest[],
    installable: readonly string[] | undefined,
  ): void {
    publish({
      manifests,
      installable: installable === undefined ? null : new Set(installable),
      settled: true,
      problem: null,
    });
  }

  async function load(): Promise<void> {
    if (inFlight) {
      queued = true;
      return;
    }
    inFlight = true;
    const controller = new AbortController();
    let timer: unknown;
    try {
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = timers.setTimeout(() => resolve('timeout'), timeoutMs);
      });
      const outcome = await Promise.race([options.readManifests(controller.signal), timedOut]);
      if (outcome === 'timeout') {
        controller.abort();
        reportProblem({ kind: 'timeout', message: options.timeoutText(timeoutMs) });
        return;
      }
      if (outcome?.ok === true && Array.isArray(outcome.manifests)) {
        publishManifests(
          outcome.manifests,
          Array.isArray(outcome.installable) ? outcome.installable : undefined,
        );
      } else {
        reportProblem({ kind: 'error', message: options.failureText(outcome) });
      }
    } catch (error) {
      reportProblem({
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (timer !== undefined) timers.clearTimeout(timer);
      inFlight = false;
      if (queued) {
        queued = false;
        void load();
      }
    }
  }

  function refresh(): void {
    if (!watching) {
      watching = true;
      options.subscribe?.(() => {
        void load();
      });
    }
    void load();
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
  };
}
