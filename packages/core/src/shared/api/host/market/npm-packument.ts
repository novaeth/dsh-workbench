import type { DiscoverProblem } from '@dsh-workbench/shared/contract/protocol/market-index';
import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import type { MarketFetchOptions } from './market-source-cache';

export interface NpmPackumentVersion {
  readonly readme?: unknown;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

export interface NpmPackument {
  readonly readme?: unknown;
  readonly versions?: Readonly<Record<string, NpmPackumentVersion>>;
}

export type NpmPackumentRead =
  | { readonly ok: true; readonly document: NpmPackument }
  | { readonly ok: false; readonly problem: DiscoverProblem };

export interface NpmPackumentReader {
  read(registry: string, name: string): Promise<NpmPackumentRead>;
}

export interface NpmPackumentReaderOptions extends MarketFetchOptions {
  readonly ttlMs?: number | undefined;
}

const DEFAULT_TIMEOUT_MS = 15 * 1000;
const DEFAULT_TTL_MS = 10 * 60 * 1000;

export function npmPackumentUrlOf(registry: string, name: string): string {
  return `${registry.replace(/\/+$/, '')}/${name.replace('/', '%2f')}`;
}

export function createNpmPackumentReader(options: NpmPackumentReaderOptions = {}): NpmPackumentReader {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const cache = new Map<string, { readonly at: number; readonly document: NpmPackument }>();

  return {
    read: async (registry, name) => {
      const key = `${registry.replace(/\/+$/, '')}|${name}`;
      const cached = cache.get(key);
      if (cached !== undefined && now() - cached.at < ttlMs) return { ok: true, document: cached.document };
      try {
        const response = await fetchImpl(npmPackumentUrlOf(registry, name), {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          return { ok: false, problem: { kind: 'http-status', detail: `HTTP ${String(response.status)}` } };
        }
        const document = (await response.json()) as NpmPackument;
        if (document === null || typeof document !== 'object') {
          return { ok: false, problem: { kind: 'format', detail: '读到的 npm 文档不是对象' } };
        }
        cache.set(key, { at: now(), document });
        return { ok: true, document };
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        const detail = messageOf(error);
        options.logger?.warn?.(`[dsh-workbench] 读 ${name} 的 npm 文档失败：${detail}`);
        return {
          ok: false,
          problem: timedOut
            ? { kind: 'timeout', detail: `读 npm 文档超过 ${String(Math.round(timeoutMs / 1000))} 秒` }
            : { kind: 'http-network', detail },
        };
      }
    },
  };
}