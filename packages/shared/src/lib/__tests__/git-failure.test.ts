import { describe, expect, it } from 'vitest';
import { gitFailureKindOf } from '../git-failure.js';

describe('gitFailureKindOf：同一句 git stderr 一个结论', () => {
  it('★ 超时、沙箱、缺失 ref 与 auth 依次归位', () => {
    expect(gitFailureKindOf('Authentication failed', true)).toBe('timeout');
    expect(gitFailureKindOf('fatal: Operation not permitted')).toBe('sandbox');
    expect(gitFailureKindOf('fatal: get EPERM')).toBe('sandbox');
    expect(gitFailureKindOf("fatal: couldn't find remote ref HEAD")).toBe('missing-head');
    expect(gitFailureKindOf("fatal: couldn't find remote ref refs/heads/nope")).toBe('missing-ref');
    expect(gitFailureKindOf('fatal: not found in upstream origin')).toBe('missing-ref');
  });

  it('★★ auth 词表统一：publickey、terminal prompts、host key、repository not found 都算凭证', () => {
    for (const line of [
      'Permission denied (publickey).',
      'fatal: could not read Username for https://x: terminal prompts disabled',
      'Host key verification failed.',
      'ERROR: Repository not found.',
      'fatal: Authentication failed for repo',
    ]) {
      expect(gitFailureKindOf(line)).toBe('auth');
    }
  });

  it('★ denied 单列：access denied / unauthorized / forbidden 不算 git 凭证', () => {
    expect(gitFailureKindOf('remote: Access denied')).toBe('denied');
    expect(gitFailureKindOf('ERR_PNPM_FETCH_401\nForbidden')).toBe('denied');
    expect(gitFailureKindOf('fatal: Unauthorized')).toBe('denied');
  });

  it('★ 文件缺失与其它网络错误分开', () => {
    expect(gitFailureKindOf("fatal: path 'market.json' does not exist in 'HEAD'")).toBe('not-found');
    expect(gitFailureKindOf('fatal: unknown revision abc')).toBe('not-found');
    expect(gitFailureKindOf('fatal: unable to access remote')).toBe('other');
    expect(gitFailureKindOf('ERR_PNPM_FETCH_404 GET https://x: Not Found')).toBe('other');
  });
});
