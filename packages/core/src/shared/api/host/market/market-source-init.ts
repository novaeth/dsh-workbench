import type { MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import {
  IndexWorkspaceError,
  gitUrlOk,
  initializeIndexWorkspace,
  type IndexGit,
} from '@dsh-workbench/shared/host-internal/supply';
import type { GitRunner } from '../git/git-process';
import { runGitProcess } from '../git/git-process';
import { MARKET_SANDBOX_DETAIL, forgetMarketSourceCache, marketIndexDirIn } from './market-source-cache';
import type { MarketSourcesStore } from './market-sources-store';

export interface MarketSourceInitRequest {
  readonly id: string;
  readonly ref?: string;
  readonly stampOnly?: boolean;
}

export interface MarketSourceInitResult {
  readonly source: MarketSourceConfig;
  readonly branch: string;
  readonly commit: string;
  readonly created: readonly string[];
  readonly changed: boolean;
}

export interface MarketSourceInitializer {
  (request: MarketSourceInitRequest): Promise<MarketSourceInitResult>;
}

export interface MarketSourceInitOptions {
  readonly root: string;
  readonly store: MarketSourcesStore;
  readonly runGit?: GitRunner;
  readonly timeoutMs?: number | undefined;
}

const DEFAULT_TIMEOUT_MS = 120 * 1000;

export function createMarketSourceInitializer(options: MarketSourceInitOptions): MarketSourceInitializer {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const runGit = options.runGit ?? runGitProcess;

  return async (request) => {
    const source = options.store.read().sources.find((one) => one.id === request.id);
    if (source === undefined) throw new Error('这个索引源已经不在了 —— 刷新后再试');
    if (source.kind !== 'git') throw new Error('只有 git 仓库能初始化成市场索引');
    if (!gitUrlOk(source.url)) throw new Error(`这个 git 地址不合格：${source.url}`);
    const asked = (request.ref ?? '').trim();
    const git: IndexGit = async (args, workdir) => {
      try {
        const ran = await runGit(args, { cwd: workdir, timeoutMs });
        return { status: ran.exitCode ?? 1, stdout: ran.stdout, stderr: ran.stderr };
      } catch (error) {
        throw new Error(`git 跑不起来：${messageOf(error)}`, { cause: error });
      }
    };
    let result;
    try {
      result = await initializeIndexWorkspace({
        git,
        root: options.root,
        source: { ...source, kind: 'git' },
        ...(asked === '' ? {} : { ref: asked }),
        indexPath: marketIndexDirIn(source),
        ...(request.stampOnly === true ? { stampOnly: true } : {}),
      });
    } catch (error) {
      if (error instanceof IndexWorkspaceError) {
        if (error.code === 'sandbox') throw new Error(MARKET_SANDBOX_DETAIL, { cause: error });
        throw new Error(error.message, { cause: error });
      }
      throw error;
    }
    const next: MarketSourceConfig = { ...source, policy: 'artifacts-in-repo', ref: result.branch };
    await options.store.apply({ action: 'save', source: next });
    forgetMarketSourceCache(options.root, source, next);
    return { source: next, branch: result.branch, commit: result.commit, created: result.created, changed: result.changed };
  };
}
