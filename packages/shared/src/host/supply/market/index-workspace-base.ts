import { join } from 'node:path';
import type { IndexSourceSpec } from '../../../contract/protocol/market-index.js';
import { marketSourceDir } from '../../data/data-root.js';
import { outputTailOf } from '../../platform/ops/shell-text.js';
import { gitUrlOk, marketSourceKey } from './market-index-parse.js';

export interface IndexGitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type IndexGit = (args: readonly string[], workdir: string) => IndexGitResult | Promise<IndexGitResult>;

export class IndexWorkspaceError extends Error {
  readonly code: string;
  readonly command: string | undefined;

  constructor(message: string, code: string, command?: string) {
    super(message);
    this.name = 'IndexWorkspaceError';
    this.code = code;
    this.command = command;
  }
}

export function tailOf(text: string): string {
  return outputTailOf(text, { lines: 4, joiner: ' | ', trim: 'text', dropEmpty: true });
}

export function sandboxOf(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.includes('operation not permitted') || /\beperm\b/.test(lower);
}

export function isGithub(url: string): boolean {
  const parsed = URL.parse(url);
  if (parsed !== null) return parsed.hostname.toLowerCase() === 'github.com';
  return /^[\w.-]+@github\.com:/i.test(url);
}

export function sourceTargetOf(
  source: IndexSourceSpec,
  root: string,
): { readonly url: string; readonly base: string; readonly worktree: string } | { readonly error: string } {
  const url = source.url.trim();
  if (!gitUrlOk(url)) return { error: `不是可用的 git 地址：${url}` };
  const base = marketSourceDir(marketSourceKey(source), root);
  return { url, base, worktree: join(base, 'worktree') };
}

export function remoteHeadTextOf(stdout: string): string {
  const line = stdout.trim().split('\n')[0] ?? '';
  return line.split(/\s+/)[0] ?? '';
}
