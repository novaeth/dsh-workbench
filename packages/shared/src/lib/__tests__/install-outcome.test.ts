import { describe, expect, it } from 'vitest';
import type { BundleChange } from '../../contract/protocol/bundle-install.js';
import {
  installCodeOf,
  installDetailOf,
  installFailureCopyOf,
  installFailureKeyOf,
  installFailureTextOf,
  installOutcomeOf,
  installVerdictCopyOf,
  installVerdictPhraseOf,
} from '../install-outcome.js';

function change(over: Partial<BundleChange>): BundleChange {
  return { application: 'failed', stage: 'install', changed: false, target: '@a/b', ...over };
}

const RESTART_HINT = '重启工作台';

describe('install-outcome：一份 BundleChange 一套裁决', () => {
  it('★ verdict / failed 按 application 归类：failed 与 cancelled 算失败，其余不算', () => {
    expect(installOutcomeOf(change({ application: 'applied' }))).toMatchObject({
      verdict: 'applied',
      failed: false,
    });
    expect(installOutcomeOf(change({ application: 'restart-required' }))).toMatchObject({
      verdict: 'restart-required',
      failed: false,
    });
    expect(installOutcomeOf(change({ application: 'overridden' }))).toMatchObject({
      verdict: 'overridden',
      failed: false,
    });
    expect(installOutcomeOf(change({ application: 'failed' }))).toMatchObject({
      verdict: 'failed',
      failed: true,
    });
    expect(installOutcomeOf(change({ application: 'cancelled' }))).toMatchObject({
      verdict: 'cancelled',
      failed: true,
    });
  });

  it('★ 失败码优先级：spec-host → errorCode → packageResult.kind → 凭据文本 → application', () => {
    expect(installCodeOf(change({ failedAt: 'spec-host', errorCode: 'disk-full' }))).toBe('spec-host');
    expect(
      installCodeOf(
        change({
          errorCode: 'disk-full',
          packageResult: { exitCode: 1, output: '', truncated: false, logPath: '', kind: 'network' },
        }),
      ),
    ).toBe('disk-full');
    expect(
      installCodeOf(
        change({
          packageResult: { exitCode: 1, output: '', truncated: false, logPath: '', kind: 'network' },
        }),
      ),
    ).toBe('network');
    expect(
      installCodeOf(
        change({
          errorCode: 'operation-error',
          errorDetail: "fatal: could not read Username for 'https://host': terminal prompts disabled",
        }),
      ),
    ).toBe('credentials');
    expect(
      installCodeOf(
        change({
          errorCode: 'operation-error',
          errorDetail: 'ERR_PNPM_FETCH_404  GET https://x: Not Found',
        }),
      ),
    ).toBe('operation-error');
    expect(installCodeOf(change({}))).toBe('failed');
  });

  it('detail 取 packageResult.output 优先，尾 3 行用 | 连接；没有就用 errorDetail', () => {
    expect(
      installDetailOf(
        change({
          errorDetail: 'errorDetail',
          packageResult: { exitCode: 1, output: 'one\ntwo\nthree\nfour', truncated: false, logPath: '' },
        }),
      ),
    ).toBe('two | three | four');
    expect(installDetailOf(change({ errorDetail: '  a\nb  ' }))).toBe('a | b');
    expect(installDetailOf(change({}))).toBe('');
  });

  it('失败码到 i18n 键只在这一张表：已知码给键，未知码抽掉', () => {
    expect(installFailureKeyOf('network')).toBe('panels.market.add.failureNetwork');
    expect(installFailureKeyOf('not-a-module-or-plugin')).toBe('panels.market.add.failureNotModuleOrPlugin');
    expect(installFailureKeyOf('module-row-remove-failed')).toBe('panels.market.add.failureModuleRowRemove');
    expect(installFailureKeyOf('no-profile-dir')).toBe('panels.market.add.failureNoProfileDir');
    expect(installFailureKeyOf('something-new')).toBeUndefined();
  });

  it('★ 宿主文案从同一张表的文案字段取：network 不再落回 failed / 原始码', () => {
    const network = installOutcomeOf(
      change({ packageResult: { exitCode: 1, output: '', truncated: false, logPath: '', kind: 'network' } }),
    );
    expect(installFailureTextOf(network, RESTART_HINT)).toBe('网络连接失败');
    expect(installVerdictPhraseOf(network, RESTART_HINT)).toBe('安装失败：网络连接失败');
    expect(installFailureTextOf(installOutcomeOf(change({})), RESTART_HINT)).toBe(
      '操作失败，但没有给出原因，详情见安装输出的对应行。',
    );
  });

  it('宿主特例文案：已安装、旧版无法卸载、装上但未加载、operation-error 用 detail', () => {
    expect(installFailureTextOf(installOutcomeOf(change({ errorCode: 'already-installed' })), RESTART_HINT)).toContain(
      '这个包已安装在当前工作台中',
    );
    for (const code of ['not-removable', 'management-required', 'stop-profile', 'bundle-in-use']) {
      expect(installFailureTextOf(installOutcomeOf(change({ errorCode: code })), RESTART_HINT)).toContain(
        '旧版无法卸载',
      );
    }
    expect(installFailureTextOf(installOutcomeOf(change({ errorCode: 'bundle-list-failed' })), RESTART_HINT)).toContain(
      '模块已安装，但 dsh 没有加载它',
    );
    expect(
      installFailureTextOf(installOutcomeOf(change({ errorCode: 'operation-error', errorDetail: 'boom' })), RESTART_HINT),
    ).toBe('boom');
    expect(installFailureTextOf(installOutcomeOf(change({ errorCode: 'operation-error' })), RESTART_HINT)).toBe(
      '安装过程中出错。',
    );
    expect(installFailureTextOf(installOutcomeOf(change({ errorCode: 'invalid-spec', errorDetail: 'boom' })), RESTART_HINT)).toBe(
      '安装过程中出错。',
    );
  });

  it('★ 文案以词条引用交出：失败与结论各给 key / params，不在这里写句子', () => {
    const blocked = installOutcomeOf(change({ errorCode: 'bundle-in-use' }));
    expect(installFailureCopyOf(blocked, RESTART_HINT)).toEqual({
      key: 'panels.market.agent.removeBlocked',
      params: { restartHint: RESTART_HINT },
    });
    expect(installVerdictCopyOf(installOutcomeOf(change({ application: 'restart-required' })), RESTART_HINT)).toEqual({
      key: 'panels.market.agent.verdict.restart',
      params: { restartHint: RESTART_HINT },
    });
    const failed = installOutcomeOf(change({ packageResult: { exitCode: 1, output: '', truncated: false, logPath: '', kind: 'network' } }));
    expect(installVerdictCopyOf(failed, RESTART_HINT)).toEqual({
      key: 'panels.market.agent.verdict.failed',
      params: { reason: '网络连接失败' },
    });
  });

  it('结论短语：五种 application 各一句', () => {
    expect(installVerdictPhraseOf(installOutcomeOf(change({ application: 'applied' })), RESTART_HINT)).toBe(
      '安装完成，已生效',
    );
    expect(
      installVerdictPhraseOf(installOutcomeOf(change({ application: 'restart-required' })), RESTART_HINT),
    ).toBe(`安装完成，要${RESTART_HINT} 才生效`);
    expect(installVerdictPhraseOf(installOutcomeOf(change({ application: 'overridden' })), RESTART_HINT)).toBe(
      '被更高层的声明覆盖，本次未生效',
    );
    expect(installVerdictPhraseOf(installOutcomeOf(change({ application: 'cancelled' })), RESTART_HINT)).toBe(
      '安装已取消，未生效',
    );
    expect(
      installVerdictPhraseOf(installOutcomeOf(change({ errorCode: 'already-installed' })), RESTART_HINT),
    ).toContain('安装失败：这个包已安装在当前工作台中');
  });
});
