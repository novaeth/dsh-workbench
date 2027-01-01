import { gitFailureKindOf } from '@dsh-workbench/shared/host-internal/git';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type { GitProbePayload, GitProbeStatus } from '@dsh-workbench/shared/contract/protocol/market-index';
import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { withoutAskpassNoise } from './git-exec.js';
import type { GitRunner } from './git-process.js';
import { runGitProcess } from './git-process.js';

const PROBE_TIMEOUT_MS = 10 * 1000;

export function classifyGitProbe(stderr: string, timedOut: boolean): GitProbeStatus {
  const kind = gitFailureKindOf(stderr, timedOut);
  return kind === 'auth' || kind === 'denied' ? 'auth' : 'unreachable';
}

export interface GitProbeOptions {
  readonly timeoutMs?: number;
  readonly runGit?: GitRunner;
}

export async function probeGitAddress(url: string, options: GitProbeOptions = {}): Promise<GitProbePayload> {
  const runGit = options.runGit ?? runGitProcess;
  let result;
  try {
    result = await runGit(['ls-remote', url, 'HEAD'], { timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS });
  } catch (error) {
    return { status: 'unreachable', detail: messageOf(error) };
  }
  if (result.exitCode === 0) return { status: 'ok' };
  const detail = tailLines(withoutAskpassNoise(result.stderr || result.stdout), 3);
  return {
    status: classifyGitProbe(`${result.stderr}\n${result.stdout}`, result.timedOut),
    ...(detail === '' ? {} : { detail }),
  };
}

const PROBE_CACHE_MS = 60 * 1000;
const PROBE_CACHE_MAX = 100;

export interface GitProbeCache {
  probe(url: string, options?: GitProbeOptions): Promise<GitProbePayload>;
  clear(): void;
}

export function createGitProbeCache(): GitProbeCache {
  const probeCache = new Map<string, { readonly at: number; readonly payload: GitProbePayload }>();
  const inFlight = new Map<string, Promise<GitProbePayload>>();

  function rememberProbe(url: string, payload: GitProbePayload): void {
    while (probeCache.size >= PROBE_CACHE_MAX) {
      let oldest = '';
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [key, value] of probeCache) {
        if (value.at < oldestAt) {
          oldest = key;
          oldestAt = value.at;
        }
      }
      if (oldest === '') break;
      probeCache.delete(oldest);
    }
    probeCache.set(url, { at: now(), payload });
  }

  return {
    probe(url: string, options: GitProbeOptions = {}): Promise<GitProbePayload> {
      const hit = probeCache.get(url);
      if (hit !== undefined && now() - hit.at < PROBE_CACHE_MS) return Promise.resolve(hit.payload);
      const running = inFlight.get(url);
      if (running !== undefined) return running;
      const promise = probeGitAddress(url, options)
        .then((payload) => {
          rememberProbe(url, payload);
          return payload;
        })
        .finally(() => {
          if (inFlight.get(url) === promise) inFlight.delete(url);
        });
      inFlight.set(url, promise);
      return promise;
    },
    clear(): void {
      probeCache.clear();
      inFlight.clear();
    },
  };
}
