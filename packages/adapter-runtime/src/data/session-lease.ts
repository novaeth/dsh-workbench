import { type DataFailure } from '@dsh-workbench/shared/host-internal/data';
import { BROWSER_SESSION_IDLE_MS } from '@dsh-workbench/shared/host-internal/runtime';
import { systemTimers, now as systemNow } from '@dsh-workbench/shared/host-internal/runtime';
import { productWrite, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { backgroundLine, type SessionDialect } from '../cli/index.js';
import { createSessionPool } from './session-pool.js';
import { createSessionQueue, type QueueWaitEvent } from './queue.js';
import { createSessionRegistry } from './session-registry.js';
import { failure } from './result.js';

export type { QueueWaitEvent } from './queue.js';

export interface SessionLeaseOptions {
  readonly seam?: Seam | undefined;
  readonly command: string;
  readonly dialectOf?: (() => SessionDialect) | undefined;
  readonly max: number;
  readonly idleMs?: number | undefined;
  readonly registryDir?: string | undefined;
  readonly queueWaitMs?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly onQueue?: ((event: QueueWaitEvent) => void) | undefined;
}

export interface SessionLeaseGuardOptions {
  readonly write: boolean;
  readonly signal?: AbortSignal | undefined;
}

export type SessionLeaseOutcome<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly result: DataFailure };

export interface SessionLease {
  guard<T>(
    session: string,
    options: SessionLeaseGuardOptions,
    work: () => Promise<T>,
  ): Promise<SessionLeaseOutcome<T>>;
  hold<T>(session: string, work: () => Promise<T>): Promise<T>;
  dispose(): Promise<void>;
}

const DEFAULT_QUEUE_WAIT_MS = 30_000;
const CLOSE_TIMEOUT_MS = 15_000;

export function createSessionLease(input: SessionLeaseOptions): SessionLease {
  const seam = input.seam;
  const clock = input.now ?? systemNow;
  const queueWaitMs = input.queueWaitMs ?? DEFAULT_QUEUE_WAIT_MS;
  const idleMs = input.idleMs ?? BROWSER_SESSION_IDLE_MS;
  const queue = createSessionQueue();
  const refs = new Map<string, number>();
  const opened = new Set<string>();
  const written = new Set<string>();
  const claimed = new Set<string>();

  async function closeSession(session: string): Promise<void> {
    if (seam === undefined) return;
    await seam
      .run({
        command: backgroundLine(
          input.command,
          ['browser', session, 'close'],
          input.dialectOf === undefined ? {} : { dialect: input.dialectOf() },
        ),
        intent: productWrite(),
        timeoutMs: CLOSE_TIMEOUT_MS,
        bestEffort: true,
      })
      .catch(() => undefined);
  }

  const pool = createSessionPool({
    max: input.max,
    close: (session) => {
      opened.delete(session);
      void closeSession(session);
    },
    now: clock,
  });
  const registry =
    input.registryDir === undefined ? undefined : createSessionRegistry({ dir: input.registryDir });

  function begin(session: string): void {
    refs.set(session, (refs.get(session) ?? 0) + 1);
    opened.add(session);
    claimed.add(session);
    registry?.claim(session);
    pool.hold(session);
  }

  async function leave(session: string): Promise<void> {
    const left = (refs.get(session) ?? 1) - 1;
    if (left > 0) {
      refs.set(session, left);
      return;
    }
    refs.delete(session);
    const wrote = written.delete(session);
    if (!opened.has(session)) return;
    pool.idle(session);
    if (!wrote) return;
    opened.delete(session);
    pool.drop(session);
    await closeSession(session);
  }

  void (async () => {
    for (const session of registry?.stale() ?? []) {
      if (claimed.has(session)) continue;
      await closeSession(session);
    }
  })();

  let timer: unknown | undefined;
  if (idleMs > 0) {
    timer = systemTimers.setInterval(() => {
      void (async () => {
        for (const session of pool.expire(idleMs)) {
          opened.delete(session);
          await closeSession(session);
        }
      })();
    }, Math.min(idleMs, 60_000));
    systemTimers.unref?.(timer);
  }

  async function guard<T>(
    session: string,
    options: SessionLeaseGuardOptions,
    work: () => Promise<T>,
  ): Promise<SessionLeaseOutcome<T>> {
    const started = clock();
    begin(session);
    try {
      const outcome = await queue.acquire(session, options.signal, queueWaitMs);
      try {
        input.onQueue?.({ session, waitedMs: clock() - started, outcome });
      } catch {
      }
      if (outcome === 'aborted') {
        return { kind: 'failed', result: failure('aborted', '已停止', { pageCode: 'aborted' }) };
      }
      if (outcome === 'timeout') {
        return {
          kind: 'failed',
          result: failure('timeout', '排队太久，没轮到这次读', { hint: '稍后重试' }),
        };
      }
      if (options.write) written.add(session);
      try {
        return { kind: 'done', value: await work() };
      } finally {
        queue.release(session);
      }
    } finally {
      await leave(session);
    }
  }

  async function hold<T>(session: string, work: () => Promise<T>): Promise<T> {
    refs.set(session, (refs.get(session) ?? 0) + 1);
    written.add(session);
    if (opened.has(session)) pool.hold(session);
    try {
      return await work();
    } finally {
      await leave(session);
    }
  }

  async function dispose(): Promise<void> {
    if (timer !== undefined) {
      systemTimers.clearInterval(timer);
      timer = undefined;
    }
    const sessions = [...opened];
    opened.clear();
    written.clear();
    registry?.release();
    for (const session of sessions) await closeSession(session);
  }

  return { guard, hold, dispose };
}
