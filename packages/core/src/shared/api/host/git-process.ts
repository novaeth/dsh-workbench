import type { Seam } from '@dsh-workbench/shared/host';
import { gitCredentialEnvOf, productWrite, quoteShellArgFor } from '@dsh-workbench/shared/host';
import { gitNoPromptProcessEnv } from './git-exec.js';

export interface GitRunResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface GitRunOptions {
  readonly cwd?: string;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
}

export type GitRunner = (args: readonly string[], options?: GitRunOptions) => Promise<GitRunResult>;

let gitSeam: Seam | undefined;

function promptlessEnv(): Readonly<Record<string, string>> {
  return gitNoPromptProcessEnv();
}

export function provideGitProcessSeam(seam: Seam | undefined): void {
  gitSeam = seam;
}

function resultOf(outcome: Awaited<ReturnType<Seam['run']>>): GitRunResult {
  const { exitCode, stdout, stderr, timedOut } = outcome;
  return { exitCode: exitCode ?? null, stdout, stderr, timedOut };
}

function withOptions<T extends object>(request: T, options: GitRunOptions): T & {
  readonly workdir?: string;
  readonly timeoutMs?: number;
} {
  const located = options.cwd === undefined ? request : { ...request, workdir: options.cwd };
  return options.timeoutMs === undefined ? located : { ...located, timeoutMs: options.timeoutMs };
}

export function createGitRunner(seam: Seam): GitRunner {
  return async (args, options = {}) =>
    resultOf(
      await seam.run(
        withOptions(
          { argv: ['git', ...args], intent: { kind: 'host' as const }, env: promptlessEnv() },
          options,
        ),
      ),
    );
}

export function createShellGitRunner(seam: Seam): GitRunner {
  return async (args, options = {}) =>
    resultOf(
      await seam.run(
        withOptions(
          {
            command: ['git', ...args].map((arg) => quoteShellArgFor(arg)).join(' '),
            intent: productWrite(),
            env: gitCredentialEnvOf(),
          },
          options,
        ),
      ),
    );
}

export const runGitProcess: GitRunner = async (args, options = {}) => {
  if (gitSeam === undefined) {
    throw new Error('git 命令还没接上执行缝（宿主域）—— 这个进程里没有可用的 shell 服务。');
  }
  return createGitRunner(gitSeam)(args, options);
};
