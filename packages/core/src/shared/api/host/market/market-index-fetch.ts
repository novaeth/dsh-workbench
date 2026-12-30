import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';

import type {
  DiscoverProblem,
  IndexSourceSpec,
  MarketIndex,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { MARKET_INDEX_PATH } from '@dsh-workbench/shared/contract/protocol/market-index';
import { assembleMarketIndex, gitUrlOk, httpUrlProblem, marketSourceKey, parseMarketIndexJson, writeJsonFileAsync, writeTextFileAsync, messageOf } from '@dsh-workbench/shared/host-internal';
import type { GitRunner } from '../git/git-process.js';
import { runGitProcess } from '../git/git-process.js';
import { createMarketCacheBlobReader, type MarketCacheBlob } from './market-cache-blob';
import {
  classifyGitFailure,
  clearStaleMarketLock,
  marketIndexDirIn,
  marketSourcePathsOf,
} from './market-source-cache';

export interface CachedIndex {
  readonly index: MarketIndex;
  readonly fetchedAt: number;
  readonly commit?: string;
}

export type IndexRead =
  | {
      readonly ok: true;
      readonly index: MarketIndex;
      readonly fetchedAt: number;
      readonly commit?: string;
    }
  | {
      readonly ok: false;
      readonly problem: DiscoverProblem;
      readonly cached?: CachedIndex;
    };

export interface MarketIndexReader {
  read(source: MarketSourceConfig, options?: { readonly force?: boolean }): Promise<IndexRead>;
  cached(source: IndexSourceSpec): CachedIndex | undefined;
}

export interface MarketFetchOptions {
  readonly fetchImpl?: ((url: string, init: RequestInit) => Promise<Response>) | undefined;
  readonly now?: (() => number) | undefined;
  readonly timeoutMs?: number | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
}

export interface MarketIndexReaderOptions extends MarketFetchOptions {
  readonly root: string;
  readonly runGit?: GitRunner | undefined;
  readonly ttlMs?: number | undefined;
  readonly maxBytes?: number | undefined;
}

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 30 * 1000;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

function writeMeta(path: string, meta: { readonly fetchedAt: number; readonly commit?: string }): Promise<void> {
  return writeJsonFileAsync(path, meta);
}

function readMeta(path: string): { readonly fetchedAt: number; readonly commit?: string } | undefined {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { fetchedAt?: unknown; commit?: unknown };
    if (typeof parsed.fetchedAt !== 'number') return undefined;
    return {
      fetchedAt: parsed.fetchedAt,
      ...(typeof parsed.commit === 'string' ? { commit: parsed.commit } : {}),
    };
  } catch {
    return undefined;
  }
}

function readCached(root: string, source: IndexSourceSpec): CachedIndex | undefined {
  const paths = marketSourcePathsOf(root, source);
  let text: string;
  try {
    text = readFileSync(paths.indexFile, 'utf8');
  } catch {
    return undefined;
  }
  const meta = readMeta(paths.metaFile);
  if (meta === undefined) return undefined;
  const parsed = parseMarketIndexJson(text);
  if (!parsed.ok) return undefined;
  return {
    index: parsed.index,
    fetchedAt: meta.fetchedAt,
    ...(meta.commit === undefined ? {} : { commit: meta.commit }),
  };
}

function httpProblemOf(url: string): DiscoverProblem | undefined {
  const bad = httpUrlProblem(url);
  return bad === undefined ? undefined : { kind: 'http-url', detail: bad };
}

function formatFailureOf(
  problems: readonly { readonly detail: string }[],
): { readonly ok: false; readonly problem: DiscoverProblem } {
  return { ok: false, problem: { kind: 'format', detail: problems.map((one) => one.detail).join('；') } };
}

function blobFailureOf(blob: Exclude<MarketCacheBlob, { readonly state: 'text' }>): { readonly ok: false; readonly problem: DiscoverProblem } {
  return blob.state === 'missing'
    ? { ok: false, problem: { kind: 'git-file', detail: blob.detail } }
    : { ok: false, problem: blob.problem };
}

function gitProblemOf(source: MarketSourceConfig): DiscoverProblem | undefined {
  if (!gitUrlOk(source.url)) {
    return { kind: 'git-network', detail: 'git 地址不合格（只收 https / ssh / scp 形式，且不能带凭据）' };
  }
  return undefined;
}

export function createMarketIndexReader(options: MarketIndexReaderOptions): MarketIndexReader {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const runGit = options.runGit ?? runGitProcess;
  const inFlight = new Map<string, Promise<IndexRead>>();
  const blobs = createMarketCacheBlobReader({
    root: options.root,
    runGit,
    timeoutMs,
    maxBytes,
    now,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });

  async function readHttp(source: MarketSourceConfig): Promise<IndexRead> {
    const bad = httpProblemOf(source.url);
    if (bad !== undefined) return { ok: false, problem: bad };
    let response: Response;
    try {
      response = await fetchImpl(source.url, {
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json' },
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return {
        ok: false,
        problem: timedOut
          ? { kind: 'timeout', detail: `拉索引超过 ${String(Math.round(timeoutMs / 1000))} 秒` }
          : { kind: 'http-network', detail: messageOf(error) },
      };
    }
    if (!response.ok) {
      return { ok: false, problem: { kind: 'http-status', detail: `HTTP ${String(response.status)}` } };
    }
    const text = await response.text();
    if (Buffer.byteLength(text) > maxBytes) {
      return { ok: false, problem: { kind: 'format', detail: `索引超过 ${String(Math.round(maxBytes / 1024))} KiB` } };
    }
    const parsed = parseMarketIndexJson(text);
    if (!parsed.ok) {
      return formatFailureOf(parsed.problems);
    }
    const fetchedAt = now();
    const paths = marketSourcePathsOf(options.root, source);
    mkdirSync(paths.directory, { recursive: true });
    await writeTextFileAsync(paths.indexFile, text);
    await writeMeta(paths.metaFile, { fetchedAt });
    return { ok: true, index: parsed.index, fetchedAt };
  }

  type RunResult = { ok: true; stdout: string } | { ok: false; problem: DiscoverProblem; stderr?: string };

  async function run(args: readonly string[], cwd?: string): Promise<RunResult> {
    try {
      const result = await runGit(args, {
        ...(cwd === undefined ? {} : { cwd }),
        timeoutMs,
        maxBytes,
      });
      if (result.exitCode !== 0) {
        return { ok: false, problem: classifyGitFailure(result.stderr, result.timedOut), stderr: result.stderr };
      }
      return { ok: true, stdout: result.stdout };
    } catch (error) {
      const text = messageOf(error);
      if (/not found|no such file|ENOENT/i.test(text)) {
        return { ok: false, problem: { kind: 'git-missing', detail: text } };
      }
      return { ok: false, problem: { kind: 'git-network', detail: text } };
    }
  }

  async function fetchInto(repo: string, ref: string): Promise<RunResult> {
    const args = ['fetch', '--depth', '1', 'origin', ref === '' ? 'HEAD' : ref];
    const first = await run(args, repo);
    if (first.ok) return first;
    if (!clearStaleMarketLock(repo, first.stderr ?? '', now(), options.logger)) return first;
    return run(args, repo);
  }

  async function branchOf(repo: string): Promise<string | undefined> {
    const result = await run(['symbolic-ref', '--short', 'HEAD'], repo);
    const branch = result.ok ? result.stdout.trim() : '';
    return branch === '' ? undefined : branch;
  }

  async function withBranch(failed: Extract<RunResult, { ok: false }>, repo: string): Promise<IndexRead> {
    if (failed.problem.kind !== 'git-empty' && failed.problem.kind !== 'git-missing-index') return failed;
    const branch = await branchOf(repo);
    return {
      ok: false,
      problem: { ...failed.problem, ...(branch === undefined ? {} : { branch }) },
    };
  }

  async function readGit(source: MarketSourceConfig): Promise<IndexRead> {
    const bad = gitProblemOf(source);
    if (bad !== undefined) return { ok: false, problem: bad };
    const paths = marketSourcePathsOf(options.root, source);
    const repo = paths.repo;
    const path = marketIndexDirIn(source);
    const ref = (source.ref ?? '').trim();
    let revision = 'FETCH_HEAD';
    mkdirSync(paths.directory, { recursive: true });
    if (!existsSync(repo)) {
      const cloned = await run([
        'clone',
        '--bare',
        '--depth',
        '1',
        ...(ref === '' ? [] : ['--branch', ref]),
        source.url,
        repo,
      ]);
      if (!cloned.ok) {
        rmSync(repo, { recursive: true, force: true });
        return cloned;
      }
      revision = 'HEAD';
    } else {
      const fetched = await fetchInto(repo, ref);
      if (!fetched.ok) return withBranch(fetched, repo);
    }
    const exists = await run(['rev-parse', '--verify', 'HEAD'], repo);
    if (!exists.ok) {
      return withBranch(
        { ok: false, problem: { kind: 'git-empty', detail: '仓库还没有任何提交' } },
        repo,
      );
    }
    const head = await run(['rev-parse', revision], repo);
    if (!head.ok) return head;
    const commit = head.stdout.trim();
    if (!/^[0-9a-f]{40}$/.test(commit)) {
      return { ok: false, problem: { kind: 'git-file', detail: `读到的 commit 不是 40 位：${commit}` } };
    }
    const listed = await run(['ls-tree', '-r', commit, '--', path], repo);
    if (!listed.ok) {
      if (listed.problem.kind === 'git-file') {
        return withBranch(
          { ok: false, problem: { kind: 'git-missing-index', detail: `索引 ${path} 不在仓库里` } },
          repo,
        );
      }
      return listed;
    }
    const rows = listed.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .flatMap((line) => {
        const [meta, file] = line.split('\t');
        const type = (meta ?? '').split(' ')[1] ?? '';
        return file === undefined ? [] : [{ type, file }];
      });
    const legacy = rows.find((one) => one.type === 'blob' && one.file === path);
    const entries = rows.filter(
      (one) => one.type === 'blob' && one.file !== path && one.file.startsWith(`${path}/`) && one.file.endsWith('.json'),
    );
    const finish = async (index: MarketIndex, text: string): Promise<IndexRead> => {
      const fetchedAt = now();
      await writeTextFileAsync(paths.indexFile, text);
      await writeMeta(paths.metaFile, { fetchedAt, commit });
      return { ok: true, index, fetchedAt, commit };
    };
    const readLegacy = async (file: string): Promise<IndexRead | undefined> => {
      const shown = await blobs.read(source, commit, file);
      if (shown.state !== 'text') return undefined;
      const parsed = parseMarketIndexJson(shown.text);
      if (!parsed.ok) {
        return formatFailureOf(parsed.problems);
      }
      return finish(parsed.index, shown.text);
    };
    if (legacy !== undefined) {
      const outcome = await readLegacy(path);
      if (outcome !== undefined) return outcome;
    }
    if (entries.length > 0) {
      const parts: { path: string; text: string }[] = [];
      let failed: IndexRead | undefined;
      const queue = [...entries];
      const worker = async (): Promise<void> => {
        for (;;) {
          const next = queue.shift();
          if (next === undefined || failed !== undefined) return;
          const shown = await blobs.read(source, commit, next.file);
          if (shown.state !== 'text') {
            failed = blobFailureOf(shown);
            return;
          }
          parts.push({ path: next.file, text: shown.text });
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, entries.length) }, () => worker()));
      if (failed !== undefined) return failed;
      const assembled = assembleMarketIndex(parts);
      if (!assembled.ok) {
        return formatFailureOf(assembled.problems);
      }
      return finish(assembled.index, `${JSON.stringify(assembled.index, null, 2)}\n`);
    }
    if (listed.stdout.trim() !== '') {
      const empty = { format: 1 as const, plugins: [] };
      return finish(empty, `${JSON.stringify(empty, null, 2)}\n`);
    }
    const legacyText = await readLegacy(MARKET_INDEX_PATH);
    if (legacyText !== undefined) return legacyText;
    return withBranch(
      { ok: false, problem: { kind: 'git-missing-index', detail: `索引 ${path} 不在仓库里` } },
      repo,
    );
  }

  async function read(source: MarketSourceConfig, callOptions: { readonly force?: boolean } = {}): Promise<IndexRead> {
    const key = marketSourceKey(source);
    const cached = readCached(options.root, source);
    if (callOptions.force !== true && cached !== undefined && now() - cached.fetchedAt < ttlMs) {
      return { ok: true, ...cached };
    }
    const running = inFlight.get(key);
    if (running !== undefined) return running;
    const promise = (source.kind === 'http' ? readHttp(source) : readGit(source))
      .catch((error: unknown) => ({
        ok: false as const,
        problem: { kind: 'unknown' as const, detail: messageOf(error) },
      }))
      .then((result) => {
        if (result.ok) return result;
        return { ...result, ...(cached === undefined ? {} : { cached }) };
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, promise);
    return promise;
  }

  return {
    read,
    cached: (source) => readCached(options.root, source),
  };
}
