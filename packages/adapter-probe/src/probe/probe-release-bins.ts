import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { type BinNeed } from '@dsh-workbench/shared/host-internal/unit';
import { releaseLatestUrlOf, releaseVersionOfJson } from '@dsh-workbench/shared/host-internal/supply';

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_FAIL_TTL_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 8_000;

interface CachedLatest {
  readonly version?: string | undefined;
  readonly at: number;
}

function tokenOf(env: NodeJS.ProcessEnv): string | undefined {
  const raw = env.GH_TOKEN ?? env.GITHUB_TOKEN;
  const trimmed = raw?.trim() ?? '';
  return trimmed === '' ? undefined : trimmed;
}

function reposOf(needs: readonly BinNeed[]): readonly string[] {
  const repos = needs
    .map((need) => (need.install?.kind === 'release' ? need.install.repo.trim() : ''))
    .filter((repo) => repo !== '');
  return [...new Set(repos)];
}

interface LatestAttempt {
  readonly version?: string | undefined;
  readonly reason?: string | undefined;
}

async function fetchLatest(options: {
  repo: string;
  fetchImpl: typeof fetch;
  token?: string | undefined;
  timeoutMs: number;
}): Promise<LatestAttempt> {
  const url = releaseLatestUrlOf(options.repo);
  let response: Response;
  try {
    response = await options.fetchImpl(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs),
      headers: {
        accept: 'application/vnd.github+json',
        ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
      },
    });
  } catch (error) {
    return { reason: `${options.repo} 的最新版查不到：${messageOf(error)}` };
  }
  if (!response.ok) {
    return { reason: `${options.repo} 的最新版查不到：HTTP ${String(response.status)}` };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    return { reason: `${options.repo} 的最新版响应读不出来：${messageOf(error)}` };
  }
  const version = releaseVersionOfJson(body);
  return version === undefined ? { reason: `${options.repo} 的最新版响应里没有版本号` } : { version };
}

export interface ReleaseLatestOptions {
  readonly needs: readonly BinNeed[];
  readonly fetchImpl?: typeof fetch | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly force?: boolean | undefined;
  readonly ttlMs?: number | undefined;
  readonly timeoutMs?: number | undefined;
  readonly now?: (() => number) | undefined;
}

export interface ReleaseBinCache {
  releaseLatestOf(options: ReleaseLatestOptions): Promise<ReadonlyMap<string, string>>;
}

export function createReleaseBinCache(): ReleaseBinCache {
  const cache = new Map<string, CachedLatest>();
  return {
    async releaseLatestOf(options) {
      const fetchImpl = options.fetchImpl ?? globalThis.fetch;
      const env = options.env ?? process.env;
      const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const now = options.now ?? Date.now;
      const token = tokenOf(env);
      const stamp = now();
      const found = new Map<string, string>();
      await Promise.all(
        reposOf(options.needs).map(async (repo) => {
          const hit = cache.get(repo);
          if (options.force !== true && hit !== undefined) {
            const ttl = hit.version === undefined ? Math.min(ttlMs, DEFAULT_FAIL_TTL_MS) : ttlMs;
            if (stamp - hit.at < ttl) {
              if (hit.version !== undefined) found.set(repo, hit.version);
              return;
            }
          }
          const attempt = await fetchLatest({
            repo,
            fetchImpl,
            ...(token === undefined ? {} : { token }),
            timeoutMs,
          });
          cache.set(repo, { ...(attempt.version === undefined ? {} : { version: attempt.version }), at: stamp });
          if (attempt.version !== undefined) found.set(repo, attempt.version);
        }),
      );
      return found;
    },
  };
}