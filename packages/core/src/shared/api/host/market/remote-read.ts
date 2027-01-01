import type { DiscoverProblem } from '@dsh-workbench/shared/contract/protocol/market-index';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { clearStaleMarketLock } from './market-source-cache';

export const DEFAULT_REMOTE_TIMEOUT_MS = 15 * 1000;

export interface HttpReadOptions {
  readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  readonly timeoutMs: number;
  readonly label: string;
  readonly headers?: HeadersInit | undefined;
  readonly redirect?: RequestRedirect | undefined;
  readonly payload?: 'text' | 'json';
}

export type HttpReadResult =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly problem: DiscoverProblem };

export function timedOutOf(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

export async function httpRead(url: string, options: HttpReadOptions): Promise<HttpReadResult> {
  try {
    const response = await options.fetchImpl(url, {
      ...(options.redirect === undefined ? {} : { redirect: options.redirect }),
      signal: AbortSignal.timeout(options.timeoutMs),
      headers: options.headers ?? { accept: 'application/json' },
    });
    if (!response.ok) {
      return { ok: false, problem: { kind: 'http-status', detail: `HTTP ${String(response.status)}` } };
    }
    const body = options.payload === 'json' ? await response.json() : await response.text();
    return { ok: true, body };
  } catch (error) {
    const detail = messageOf(error);
    return {
      ok: false,
      problem: timedOutOf(error)
        ? { kind: 'timeout', detail: `${options.label}超过 ${String(Math.round(options.timeoutMs / 1000))} 秒` }
        : { kind: 'http-network', detail },
    };
  }
}

export interface GitFetchRetryOptions<T> {
  readonly fetch: () => Promise<T>;
  readonly repo: string;
  readonly now: () => number;
  readonly logger?: { warn?(message: string): void } | undefined;
}

export function gitFetchWithLockRetry<T extends { readonly exitCode?: number | null; readonly ok?: boolean; readonly stderr?: string }>(
  options: GitFetchRetryOptions<T>,
): Promise<T> {
  return (async () => {
    const first = await options.fetch();
    if (first.exitCode === 0 || first.ok === true) return first;
    if (!clearStaleMarketLock(options.repo, first.stderr ?? '', options.now(), options.logger)) return first;
    return options.fetch();
  })();
}

export function thrownGitProblemOf(error: unknown): DiscoverProblem {
  const detail = messageOf(error);
  return /not found|no such file|ENOENT/i.test(detail)
    ? { kind: 'git-missing', detail }
    : { kind: 'git-network', detail };
}
