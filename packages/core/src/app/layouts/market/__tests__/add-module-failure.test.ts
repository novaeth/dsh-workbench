import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries, zh } from '@dsh-workbench/shared';
import type { Translate } from '@dsh-workbench/shared';
import { RESTART_REASONS, type BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import {
  failureCode,
  failureReason,
  failureReasonKey,
  problemKey,
  restartWhy,
  restartWhyKey,
  resultKindOf,
  supplyCauseKey,
  supplyKey,
  verdictKey,
} from '../add/add-module-failure';

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, value);
  return text;
}) as unknown as Translate;

const change = (over: Partial<BundleChange> = {}): BundleChange => ({
  application: 'failed',
  stage: 'install',
  changed: false,
  target: 'x',
  ...over,
});

describe('添加模块浮层：失败原因与结果话术', () => {
  it('九种预检拒因各有各的话（照 dsh 的 installProblem*）', () => {
    const problems = [
      'invalid-spec',
      'already-installed',
      'not-found',
      'not-a-package',
      'not-a-bundle',
      'not-a-workbench-module',
      'not-a-module-or-plugin',
      'network',
      'unknown',
    ] as const;
    const keys = problems.map(problemKey);
    expect(new Set(keys).size).toBe(problems.length);
    for (const key of keys) expect(key in zh, key).toBe(true);
  });

  it('★ 新拒因说人话：外壳 / 协议 / 声明 / 清单 / apiVersion 一个都不许出现（ADR-0038 §2.6.1 那条）', () => {
    const banned = ['外壳', '协议', '声明', '清单', 'apiVersion'];
    const reasonKey = failureReasonKey('not-a-module-or-plugin');
    expect(reasonKey).toBeDefined();
    const terms = {
      plugin: zh['runtime.plugin'],
      pluginOf: zh['runtime.pluginOf'],
      pluginThing: zh['runtime.pluginThing'],
      pluginArea: zh['runtime.pluginArea'],
    };
    const seen = [
      t(problemKey('not-a-module-or-plugin'), terms),
      t('panels.market.add.failed', { ...terms, reason: t(reasonKey ?? '', terms) }),
    ];

    for (const text of seen) {
      for (const word of banned) expect(text, `${word} in ${text}`).not.toContain(word);
      expect(text).toContain(zh['runtime.pluginOf']);
    }
  });

  it('★ 「不是组合包」那句只留给判不出的两种（git / tarball）：说清这两种看不出它是什么，并指向包名 / 本地目录', () => {
    const sentence = t('panels.market.add.problemNotBundle', { reason: '没有 cordis.patch.yml' });

    expect(sentence).toContain('git');
    expect(sentence).toContain('tarball');
    expect(sentence).toContain('包名');
    expect(sentence).toContain('本地目录');
    expect(sentence).toContain('无法判断类型');
  });

  it('★ 按包名来的插件**不再**落到那句：两语言都不许再说"插件不走这个入口 / 改用包名"（那正是自相矛盾的来源）', () => {
    const banned: Readonly<Record<'zh' | 'en', readonly string[]>> = {
      zh: ['不走这里', '不走这个入口', '改用包名'],
      en: ['does not go through here', 'use its package name instead'],
    };
    for (const language of ['zh', 'en'] as const) {
      const sentence = dictionaries[language]['panels.market.add.problemNotBundle'] ?? '';
      for (const word of banned[language]) expect(sentence, `${language}: ${word}`).not.toContain(word);
      expect(sentence, language).toContain('tarball');
    }
  });


  it('★ 装完那句话按结果分档：插件这一档排在"要重启"前面，永远不说重启', () => {
    const at = (application: string, supplyState = 'no-needs', plugin = false): string =>
      resultKindOf({
        change: change({ application: application as BundleChange['application'] }),
        supplyState,
        plugin,
      });

    expect(at('applied', 'no-needs', true)).toBe('plugin');
    expect(at('applied')).toBe('took-effect');
    expect(at('failed')).toBe('failed');
    expect(at('restart-required')).toBe('restart');
    expect(at('cancelled')).toBe('cancelled');
    expect(at('applied', 'not-a-module')).toBe('quiet');
    expect(at('applied', 'failed')).toBe('supply-failed');
    expect(at('restart-required', 'failed')).toBe('supply-failed');
    expect(at('applied', 'failed', true)).toBe('plugin');
  });

  it('★ 依赖没装成的类别各有可行动的一句，中英都有', () => {
    const causes = ['build-blocked', 'env-missing', 'no-install-method', 'command-failed'] as const;
    for (const cause of causes) {
      const key = supplyCauseKey(cause);
      expect((zh as Record<string, string>)[key], cause).toBeTruthy();
      expect(dictionaries.en[key as never], cause).toBeTruthy();
    }
    expect(new Set(causes.map(supplyCauseKey)).size).toBe(causes.length);
  });

  it('★ 要重启时连「为什么」一起说出来：五种理由各有自己一句人话，中英都有，参数也填上了', () => {
    for (const reason of RESTART_REASONS) {
      const key = `panels.market.add.restartWhy.${reason}`;
      expect(restartWhyKey(reason), reason).toBe(key);
      expect((zh as Record<string, string>)[key], reason).toBeTruthy();
      expect(dictionaries.en[key as never], reason).toBeTruthy();
      expect((zh as Record<string, string>)[key], reason).not.toContain('{');
    }

    const why = restartWhy(change({ application: 'restart-required', restartReason: 'package-moved' }), t);
    expect(why).toContain('这个版本需要重启的原因');
    expect(why).toContain((zh as Record<string, string>)['panels.market.add.restartWhy.package-moved']);

    expect(restartWhyKey(undefined)).toBeUndefined();
    expect(restartWhy(change({ application: 'restart-required' }), t)).toBeUndefined();
    expect(restartWhy(change({ application: 'applied', restartReason: 'no-hmr' }), t)).toBeTruthy();
  });

  it('失败原因：错误码优先、其次 pnpm 的失败种类、最后才是 application；Git 直连失败单独一类', () => {
    expect(
      failureCode(
        change({
          errorCode: 'disk-full',
          packageResult: { exitCode: 1, output: '', truncated: false, logPath: '', kind: 'build-blocked' },
        }),
      ),
    ).toBe('disk-full');
    expect(failureCode(change({ failedAt: 'spec-host' }))).toBe('spec-host');
    expect(failureReasonKey('build-blocked')).toBe('panels.market.add.failureBuildBlocked');
    expect(failureReasonKey('already-installed')).toBe('panels.market.add.failureInstalled');
    expect(failureReasonKey('something-new')).toBeUndefined();
    expect(failureReason('disk-full', 'failed', t)).toBe('磁盘空间不足，安装已停止');
    expect(
      failureCode(
        change({
          errorCode: 'operation-error',
          errorDetail: "fatal: could not read Username for 'https://host': terminal prompts disabled",
        }),
      ),
    ).toBe('credentials');
    expect(
      failureCode(change({ errorCode: 'operation-error', errorDetail: 'ERR_PNPM_FETCH_404  GET https://x: Not Found' })),
    ).toBe('operation-error');
    expect(failureReason('credentials', 'failed', t)).toContain('要凭证');
    expect(
      failureReason(
        'incompatible-version',
        'failed',
        t,
        change({
          errorCode: 'incompatible-version',
          incompatible: [
            {
              name: '@a/mod',
              version: '0.2.0',
              runtimeVersion: '1.0.0',
              requirements: { 'engines.dsh': '>=2.0.0' },
            },
          ],
        }),
      ),
    ).toBe('这个版本要求 dsh 2.0.0 或更高，当前为 1.0.0。 升级 dsh 后重启再试。');
    expect(failureReason('failed', 'failed', t)).toBe('操作失败，但没有给出原因，详情见安装输出的对应行。');
    expect(
      failureReason(
        'failed',
        'failed',
        t,
        change({ application: 'failed', errorDetail: 'ERR_PNPM_FETCH_404 找不到 @acme/notes@1.1.0\n第二行' }),
      ),
    ).toBe('ERR_PNPM_FETCH_404 找不到 @acme/notes@1.1.0');
    expect(failureReason('some-new-code', 'failed', t)).toBe('some-new-code');
  });

  it('供给四种说法各一，no-needs 不说话', () => {
    expect(supplyKey('installed')).toBeUndefined();
    expect(supplyKey('pending-restart')).toBe('panels.market.add.supplyPending');
    expect(supplyKey('failed')).toBe('panels.market.add.supplyFailed');
    expect(supplyKey('not-a-module')).toBe('panels.market.add.notModule');
    expect(supplyKey('no-needs')).toBeUndefined();
  });

  it('结果话术：cancelled 不说成失败', () => {
    expect(verdictKey(change({ application: 'applied' }))).toBe('panels.market.add.doneApplied');
    expect(verdictKey(change({ application: 'restart-required' }))).toBe('panels.market.add.doneRestart');
    expect(verdictKey(change({ application: 'cancelled' }))).toBe('panels.market.add.cancelled');
    expect(verdictKey(change({ stage: 'remove', application: 'applied' }))).toBe(
      'panels.market.add.removed',
    );
    expect(verdictKey(change({ stage: 'remove', application: 'restart-required' }))).toBe(
      'panels.market.add.removedRestart',
    );
    expect(verdictKey(change({ application: 'failed' }))).toBe('panels.market.add.failed');
    expect(verdictKey(change({ application: 'overridden' }))).toBe(
      'panels.market.failure.code.overridden',
    );
    expect(
      resultKindOf({
        change: change({ application: 'overridden' }),
        supplyState: 'installed',
        plugin: false,
      }),
    ).toBe('overridden');
  });
});

describe('市场自己报的失败码都有专属文案', () => {
  const GENERIC_OK = new Set(['operation-error']);

  it('★ 装/卸两条路里写死的码都落在专属句上，不落回「原因不明」', () => {
    const source = ['market-routes/market-route.ts', 'market-transaction/market-remove.ts']
      .map((name) => readFileSync(new URL(`../../../../modules/panels/model/${name}`, import.meta.url), 'utf8'))
      .join('\n');
    const codes = new Set([...source.matchAll(/errorCode: '([a-z-]+)'/g)].map((match) => match[1]));

    expect(codes.size).toBeGreaterThan(3);
    for (const code of codes) {
      const key = failureReasonKey(code);
      expect(key, code).toBeDefined();
      if (!GENERIC_OK.has(code)) expect(key, code).not.toBe('panels.market.add.failureGeneric');
    }
  });

  it('★ 装上但没写行、卸掉但没删行是两个码，各有各的说法', () => {
    expect(failureReasonKey('module-row-failed')).toBe('panels.market.add.failureModuleRow');
    expect(failureReasonKey('bundle-list-failed')).toBe('panels.market.add.failureBundleList');
    expect(failureReasonKey('module-row-remove-failed')).toBe('panels.market.add.failureModuleRowRemove');
    expect(failureReasonKey('no-profile-dir')).toBe('panels.market.add.failureNoProfileDir');
  });
});
