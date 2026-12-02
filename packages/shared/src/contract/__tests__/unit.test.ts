import { describe, expect, it } from 'vitest';
import type { BinInstall, Need } from '../needs.js';
import { effectiveNeedsOf, needsOf, provisionableNeedsOf, type UnitManifest } from '../unit.js';

function manifest(needs?: readonly Need[]): UnitManifest {
  return {
    id: 'issues',
    titleKey: 'issues.mine', card: { order: 10 },
    tools: [],
    host: { inject: [] },
    ...(needs === undefined ? {} : { needs }),
  };
}

const npm = { kind: 'npm' as const, registryEnv: 'WB_NPM', registryDefault: 'https://registry.example/' };

describe('provisionableNeedsOf（缺来源时那条回退口径，宿主与浏览器共用一份）', () => {
  it('写了 sources 的 extension / lib → 宿主可代装', () => {
    const needs: Need[] = [
      { kind: 'extension', runtime: 'opencli', name: 'demo', purpose: '测试', sources: [npm] },
      { kind: 'lib', name: 'opencli-workflow', purpose: '测试', sources: [npm] },
    ];
    expect(provisionableNeedsOf(manifest(needs)).map((need) => need.name)).toEqual([
      'demo',
      'opencli-workflow',
    ]);
  });

  it('★ 没写 sources 的 extension、bin、env 都不算供给 —— 它们不是市场门槛，只是「我自己装，你帮我判」', () => {
    const needs: Need[] = [
      { kind: 'extension', runtime: 'opencli', name: 'demo', purpose: '测试' },
      { kind: 'bin', name: 'gitops', purpose: '测试' },
      { kind: 'env', name: 'DSH_TOKEN', purpose: '测试' },
    ];
    expect(provisionableNeedsOf(manifest(needs))).toEqual([]);
    expect(provisionableNeedsOf(manifest([]))).toEqual([]);
    expect(provisionableNeedsOf(manifest())).toEqual([]);
  });

  it('★ 只声明「运行时自带」的 extension 不算供给 —— 宿主不该去装它', () => {
    const needs: Need[] = [
      { kind: 'extension', runtime: 'opencli', name: 'zhihu', purpose: '测试', sources: [{ kind: 'builtin' }] },
    ];
    expect(provisionableNeedsOf(manifest(needs))).toEqual([]);
  });

  it('needsOf 没写就是空表', () => {
    expect(needsOf(manifest())).toEqual([]);
  });
});

const binNpm = (name: string, install: Extract<BinInstall, { kind: 'npm' }>): Need => ({
  kind: 'bin',
  name,
  purpose: '跑平台命令',
  install,
});

describe('effectiveNeedsOf：npm 装出来的命令，也当依赖管', () => {
  it('★ bin 的 npm 安装来源 → 摊出一条同名 lib（包名 / 版本 / registry 跟 install 一致）', () => {
    const needs = [
      binNpm('gitops', {
        kind: 'npm',
        package: 'opencli-workflow',
        version: '^1.1.28',
        registryEnv: 'WB_NPM',
        registryDefault: 'https://registry.example/',
      }),
    ];

    const got = effectiveNeedsOf(manifest(needs));

    expect(got).toHaveLength(2);
    expect(got[1]).toEqual({
      kind: 'lib',
      name: 'opencli-workflow',
      purpose: '跑平台命令',
      required: false,
      version: '^1.1.28',
      sources: [
        {
          kind: 'npm',
          package: 'opencli-workflow',
          registryEnv: 'WB_NPM',
          registryDefault: 'https://registry.example/',
        },
      ],
    });
  });

  it('没写 version → 派生出来的 lib 也不钉版本（不假装是 latest）', () => {
    const got = effectiveNeedsOf(manifest([binNpm('gitops', { kind: 'npm', package: 'opencli-workflow' })]));

    expect(got[1]).toEqual({
      kind: 'lib',
      name: 'opencli-workflow',
      purpose: '跑平台命令',
      required: false,
      sources: [{ kind: 'npm', package: 'opencli-workflow' }],
    });
  });

  it('command 形式的 bin、没写安装来源的 bin → 不派生（一句命令不是包）', () => {
    const needs: Need[] = [
      { kind: 'bin', name: 'gh', purpose: '测试', install: { kind: 'command', line: 'brew install gh' } },
      { kind: 'bin', name: 'opencli', purpose: '测试' },
    ];

    expect(effectiveNeedsOf(manifest(needs))).toEqual(needs);
  });

  it('★ 作者已经写了同名 lib → 不重复，留着作者那条', () => {
    const declared: Need = { kind: 'lib', name: 'opencli-workflow', version: '^1.1.28', purpose: '作者写的' };
    const gitops = binNpm('gitops', { kind: 'npm', package: 'opencli-workflow' });

    expect(effectiveNeedsOf(manifest([gitops, declared]))).toEqual([gitops, declared]);
  });

  it('没有 needs 时原样返回', () => {
    expect(effectiveNeedsOf(manifest())).toEqual([]);
    expect(effectiveNeedsOf(manifest([]))).toEqual([]);
  });
});
