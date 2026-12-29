import { describe, expect, it } from 'vitest';
import { installFailureFactsOf, recoveryOf } from '../install-attempt.js';

describe('installFailureFactsOf：三套词表的样例收进一份事实', () => {
  it('瞬时代码（原 transient-fetch 词表）', () => {
    for (const text of [
      'ERR_PNPM_FETCH_404  GET https://registry.npmjs.org/x: Not Found',
      'ERR_PNPM_META_FETCH_FAIL  request failed, reason: socket hang up',
      'fetch failed (cause: Error: EPROTO wrong version number)',
      'onHttpSocketClose',
    ]) {
      const facts = installFailureFactsOf(text);
      expect(facts.transient, text).toBe(true);
      expect(facts.kind, text).toBe('unknown');
    }
  });

  it('证书类归网络，也算瞬时（opencli 安装会重试）', () => {
    for (const text of [
      'unable to verify the first certificate',
      'self-signed certificate in certificate chain',
      'CERT_HAS_EXPIRED',
    ]) {
      const facts = installFailureFactsOf(text);
      expect(facts.network, text).toBe(true);
      expect(facts.transient, text).toBe(true);
    }
  });

  it('store 对不上（shared 词表）', () => {
    const facts = installFailureFactsOf('ERR_PNPM_UNEXPECTED_STORE  expected /a, got /b');
    expect(facts.storeMismatch).toBe(true);
    expect(facts.transient).toBe(false);
  });

  it('auth / permission / disk 用 shared classifyInstallFailure 的词表', () => {
    expect(installFailureFactsOf('ERR_PNPM_FETCH_401  Unauthorized').kind).toBe('auth');
    expect(installFailureFactsOf('npm error code ENEEDAUTH').kind).toBe('auth');
    expect(installFailureFactsOf('npm error code EACCES').kind).toBe('permission');
    expect(installFailureFactsOf('EPERM: operation not permitted').kind).toBe('permission');
    expect(installFailureFactsOf('ENOSPC: no space left on device').kind).toBe('disk-full');
    expect(installFailureFactsOf('something odd happened').kind).toBe('unknown');
  });

  it('网络 / 命令缺失沿用 preflight 词表', () => {
    expect(installFailureFactsOf('npm ERR! code ENOTFOUND').network).toBe(true);
    expect(installFailureFactsOf('ERR_PNPM_FETCH_500  Internal Server Error').network).toBe(true);
    expect(installFailureFactsOf('command not found: opencli').missing).toBe(true);
    expect(installFailureFactsOf('something odd happened').missing).toBe(false);
  });
});

describe('recoveryOf：每个调用点的具名策略', () => {
  const transient = installFailureFactsOf('ERR_PNPM_FETCH_404');
  const mismatch = installFailureFactsOf('ERR_PNPM_UNEXPECTED_STORE');
  const unknown = installFailureFactsOf('something odd happened');
  const unresolved = installFailureFactsOf('+ 装完了', true);

  it('transient-retry：瞬时先重试，store 对不上 / 装完读不到清库', () => {
    expect(recoveryOf(transient, 'transient-retry')).toBe('retry');
    expect(recoveryOf(mismatch, 'transient-retry')).toBe('clear-store');
    expect(recoveryOf(unresolved, 'transient-retry')).toBe('clear-store');
    expect(recoveryOf(unknown, 'transient-retry')).toBe('none');
  });

  it('store-heal：只对 store 对不上清库', () => {
    expect(recoveryOf(mismatch, 'store-heal')).toBe('clear-store');
    expect(recoveryOf(transient, 'store-heal')).toBe('none');
    expect(recoveryOf(unresolved, 'store-heal')).toBe('none');
  });

  it('self-update：只对装完缺包（unresolved）清库', () => {
    expect(recoveryOf(unresolved, 'self-update')).toBe('clear-store');
    expect(recoveryOf(mismatch, 'self-update')).toBe('none');
    expect(recoveryOf(transient, 'self-update')).toBe('none');
  });
});
