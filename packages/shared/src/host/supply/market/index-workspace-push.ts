import { tailOf } from './index-workspace-base.js';
import type { IndexGit } from './index-workspace-base.js';

export interface PushAttempt {
  readonly git: IndexGit;
  readonly workdir: string;
  readonly branch: string;
  readonly baseSha: string;
  readonly redo: () => Promise<string>;
}

export type PushOutcome =
  | { readonly ok: true; readonly sha: string }
  | { readonly ok: false; readonly sha: string; readonly code: string; readonly reason: string };

export async function replicatePush(attempt: PushAttempt): Promise<PushOutcome> {
  const run = async (args: readonly string[], workdir: string) => await attempt.git(args, workdir);
  const revOf = async (ref: string): Promise<string> => {
    const result = await run(['rev-parse', ref], attempt.workdir);
    return result.status === 0 ? result.stdout.trim() : '';
  };
  let last = '';
  let sha = '';
  for (let count = 0; count < 3; count += 1) {
    sha = await attempt.redo();
    const pushed = await run(['push', 'origin', `HEAD:refs/heads/${attempt.branch}`], attempt.workdir);
    if (pushed.status === 0) return { ok: true, sha };
    last = tailOf(`${pushed.stdout}\n${pushed.stderr}`);
    const fetched = await run(['fetch', 'origin', attempt.branch], attempt.workdir);
    if (fetched.status !== 0) return { ok: false, sha, code: 'git-auth', reason: last };
    const remote = await revOf(`origin/${attempt.branch}`);
    const ancestor =
      attempt.baseSha === '' ||
      (await run(['merge-base', '--is-ancestor', attempt.baseSha, `origin/${attempt.branch}`], attempt.workdir)).status === 0;
    if (!ancestor) {
      return {
        ok: false,
        sha,
        code: 'git-market-rewritten',
        reason: `远端 ${attempt.branch} 的历史被改写过（本地基点不在它的祖先里）—— 不会自动合并：${last}`,
      };
    }
    if (remote === '' || remote === attempt.baseSha) {
      return { ok: false, sha, code: 'git-market-protected', reason: last };
    }
    const reset = await run(['reset', '--hard', `origin/${attempt.branch}`], attempt.workdir);
    if (reset.status !== 0) {
      return { ok: false, sha, code: 'index-write', reason: `同步远端失败：${tailOf(reset.stderr)}` };
    }
  }
  return {
    ok: false,
    sha,
    code: 'index-write',
    reason: `远端持续变化，重试 3 次仍未成功（${last}）—— 请稍后重试`,
  };
}
