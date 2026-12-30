import { describe, expect, it } from 'vitest';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import {
  failedOf,
  failureCodeOf,
  failureDetailOf,
  failureTextOf,
  verdictPhraseOf,
} from '../market-transaction/install-verdict';

function change(over: Partial<BundleChange>): BundleChange {
  return { application: 'failed', stage: 'install', changed: false, target: '@a/b', ...over };
}

describe('install-verdict：application × errorCode 的结论短语', () => {
  it('applied / restart-required / overridden / cancelled 各一句', () => {
    expect(verdictPhraseOf(change({ application: 'applied' }))).toBe('安装完成，已生效');
    expect(verdictPhraseOf(change({ application: 'restart-required' }))).toBe(
      `安装完成，要${hostSurface().restartHint} 才生效`,
    );
    expect(verdictPhraseOf(change({ application: 'overridden' }))).toBe('被更高层的声明覆盖，本次未生效');
    expect(verdictPhraseOf(change({ application: 'cancelled' }))).toBe('安装已取消，未生效');
  });

  it('failed 的专门码文案不变', () => {
    expect(failureTextOf(change({ errorCode: 'already-installed' }))).toContain('它已在这份工作台配置中');
    for (const code of ['not-removable', 'management-required', 'stop-profile', 'bundle-in-use']) {
      expect(failureTextOf(change({ errorCode: code }))).toContain('旧版无法卸载');
    }
    expect(failureTextOf(change({ errorCode: 'bundle-list-failed' }))).toContain('模块已安装，但 dsh 没有加载它');
  });

  it('failureCodeOf 取 errorCode，缺省回落 application', () => {
    expect(failureCodeOf(change({ errorCode: 'boom' }))).toBe('boom');
    expect(failureCodeOf(change({}))).toBe('failed');
  });

  it('failureDetailOf：packageResult.output 优先，取尾 3 行以 | 连接', () => {
    const detail = failureDetailOf(
      change({
        errorCode: 'operation-error',
        errorDetail: 'errorDetail',
        packageResult: { exitCode: 1, output: 'one\ntwo\nthree\nfour', truncated: false, logPath: '' },
      }),
    );

    expect(detail).toBe('two | three | four');
  });

  it('failureDetailOf：没有 packageResult 时用 errorDetail；空白给空串', () => {
    expect(failureDetailOf(change({ errorDetail: '  a\nb  ' }))).toBe('a | b');
    expect(failureDetailOf(change({}))).toBe('');
  });

  it('operation-error 带 detail 时用它，否则用码；别的码仍用码', () => {
    expect(failureTextOf(change({ errorCode: 'operation-error', errorDetail: 'boom' }))).toBe('boom');
    expect(failureTextOf(change({ errorCode: 'operation-error' }))).toBe('operation-error');
    expect(failureTextOf(change({ errorCode: 'invalid-spec', errorDetail: 'boom' }))).toBe('invalid-spec');
    expect(failureTextOf(change({}))).toBe('failed');
  });

  it('failedOf 把 failed 与 cancelled 都算失败，其余不算', () => {
    expect(failedOf(change({ application: 'failed' }))).toBe(true);
    expect(failedOf(change({ application: 'cancelled' }))).toBe(true);
    expect(failedOf(change({ application: 'overridden' }))).toBe(false);
    expect(failedOf(change({ application: 'applied' }))).toBe(false);
  });

  it('failed 的结论短语走 failureTextOf', () => {
    expect(verdictPhraseOf(change({ errorCode: 'already-installed' }))).toContain('安装失败：它已在这份工作台配置中');
  });
});
