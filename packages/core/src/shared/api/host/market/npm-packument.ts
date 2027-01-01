import type { DiscoverProblem } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketFetchOptions } from './market-source-cache';
import { DEFAULT_REMOTE_TIMEOUT_MS, httpRead } from './remote-read';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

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

const DEFAULT_TIMEOUT_MS = DEFAULT_REMOTE_TIMEOUT_MS;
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
      const read = await httpRead(npmPackumentUrlOf(registry, name), {
        fetchImpl,
        timeoutMs,
        label: '读 npm 文档',
        payload: 'json',
      });
      if (!read.ok) {
        if (read.problem.kind !== 'http-status' && read.problem.kind !== 'format') {
          hostLogOf(options).warn(`读 ${name} 的 npm 文档失败：${read.problem.detail}`);
        }
        return read;
      }
      const document = read.body as NpmPackument;
      if (document === null || typeof document !== 'object') {
        return { ok: false, problem: { kind: 'format', detail: '读到的 npm 文档不是对象' } };
      }
      cache.set(key, { at: now(), document });
      return { ok: true, document };
    },
  };
}