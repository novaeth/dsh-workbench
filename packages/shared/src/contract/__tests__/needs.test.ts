import { describe, expect, it } from 'vitest';
import {
  NEED_KINDS,
  NEED_KIND_SPECS,
  SUPPLY_SOURCE_KINDS,
  needBehindOf,
  needIdOf,
  needProblemsOf,
  needsProblemsOf,
} from '../needs.js';

const npm = { kind: 'npm', package: '@acme/plugin-demo', registryDefault: 'https://registry.test/' };
const base = { kind: 'lib', name: 'demo', purpose: '测试', sources: [npm] };

function errorsOf(need: unknown): readonly string[] {
  return needProblemsOf('demo', need, 0).errors;
}

describe('needs 校验矩阵', () => {
  it('空白 id 与缺省 id 的 needIdOf 都是 kind:name；声明校验仍拒空白 id', () => {
    expect(needIdOf({ kind: 'lib', name: 'demo', purpose: '测试', id: '   ' })).toBe('lib:demo');
    expect(needIdOf({ kind: 'lib', name: 'demo', purpose: '测试' })).toBe('lib:demo');
    expect(
      needsProblemsOf('demo', [
        { kind: 'lib', name: 'demo', purpose: '测试', id: '   ' },
      ]).errors.join(' '),
    ).toContain('id 是空串');
  });

  it('★ 四种 kind 的最小声明都过；注册表与 NEED_KINDS 一一对应', () => {
    expect(
      needsProblemsOf('demo', [
        { kind: 'bin', name: 'gitops', purpose: '部署' },
        { kind: 'extension', runtime: 'opencli', name: 'demo', purpose: '面板', sources: [npm] },
        base,
        { kind: 'env', name: 'DSH_TOKEN', secret: true, purpose: '只读接口' },
      ]).errors,
    ).toEqual([]);
    expect(Object.keys(NEED_KIND_SPECS).sort()).toEqual([...NEED_KINDS].sort());
  });

  it('未知 kind / 未知 source.kind → 红，并点名', () => {
    const unknownKind = errorsOf({ kind: 'mcp', name: 'x', purpose: '测试' });
    expect(unknownKind.join(' ')).toContain('needs[0].kind 不认识');
    const unknownSource = errorsOf({ ...base, sources: [{ kind: 'tarball', url: 'x' }] });
    expect(unknownSource.join(' ')).toContain('sources[0].kind 不认识');
    expect(new Set(Object.values(NEED_KIND_SPECS).flatMap((spec) => spec.sources))).toEqual(
      new Set(SUPPLY_SOURCE_KINDS),
    );
  });

  it('bin 声明 install → 过；install 写歪了要判红并点名', () => {
    expect(
      errorsOf({
        kind: 'bin',
        name: 'gitops',
        purpose: '平台命令',
        scope: 'machine',
        install: { kind: 'command', line: 'brew install acme/tap/gitops', platforms: ['darwin'] },
        docs: 'https://internal/gitops',
      }),
    ).toEqual([]);

    expect(
      errorsOf({ kind: 'bin', name: 'x', purpose: 'p', scope: 'machine', install: { kind: 'brew', line: 'x' } }).join(' '),
    ).toContain(
      'install.kind 只认 command',
    );
    expect(
      errorsOf({ kind: 'bin', name: 'x', purpose: 'p', scope: 'machine', install: { kind: 'command', line: '' } }).join(' '),
    ).toContain(
      'install.line 没写',
    );
    expect(
      errorsOf({
        kind: 'bin',
        name: 'x',
        purpose: 'p',
        scope: 'machine',
        install: { kind: 'command', line: 'x', platforms: ['mac'] },
      }).join(' '),
    ).toContain('darwin / linux / win32');
    expect(
      errorsOf({
        kind: 'bin',
        name: 'x',
        purpose: 'p',
        scope: 'machine',
        install: { kind: 'command', line: 'x', url: 'y' },
      }).join(' '),
    ).toContain(
      'install 有不认识的字段 url',
    );
  });

  it('★ scope：默认 runtime；command 只配 machine，npm 只配 runtime', () => {
    expect(errorsOf({ kind: 'bin', name: 'gh', purpose: '开 PR' })).toEqual([]);
    expect(errorsOf({ kind: 'bin', name: 'gh', purpose: '开 PR', scope: 'machine' })).toEqual([]);
    expect(errorsOf({ kind: 'bin', name: 'gitops', purpose: 'p', install: { kind: 'npm', package: 'opencli-workflow' } })).toEqual(
      [],
    );
    expect(
      errorsOf({ kind: 'bin', name: 'gitops', purpose: 'p', scope: 'runtime', install: { kind: 'npm', package: 'opencli-workflow' } }),
    ).toEqual([]);

    expect(
      errorsOf({ kind: 'bin', name: 'gh', purpose: 'p', install: { kind: 'command', line: 'brew install gh' } }).join(' '),
    ).toContain('install 是 command');
    expect(
      errorsOf({ kind: 'bin', name: 'gh', purpose: 'p', scope: 'machine', install: { kind: 'npm', package: 'gh-cli' } }).join(' '),
    ).toContain('install 是 npm');
    expect(errorsOf({ kind: 'bin', name: 'gh', purpose: 'p', scope: 'robot' }).join(' ')).toContain('scope 只认 runtime');
  });

  it('★ release 安装：repo / 版本 / 每平台资产 / 归档里的 bin 都要写对', () => {
    const gh = {
      kind: 'bin',
      name: 'gh',
      purpose: '开 PR',
      install: {
        kind: 'release',
        repo: 'cli/cli',
        version: '2.106.0',
        assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
        bin: 'bin/gh',
        sha256: 'gh_${version}_checksums.txt',
      },
    };
    expect(errorsOf(gh)).toEqual([]);

    const bad = (install: Record<string, unknown>): string =>
      errorsOf({ ...gh, install: { ...gh.install, ...install } }).join(' ');
    expect(bad({ repo: 'cli' })).toContain('install.repo 要写成 owner/name');
    expect(bad({ version: '' })).toContain('install.version 没写');
    expect(bad({ bin: '' })).toContain('install.bin 没写');
    expect(bad({ bin: '../gh' })).toContain('不许带 ..');
    expect(bad({ assets: {} })).toContain('install.assets 是空对象');
    expect(bad({ assets: { macos: 'x.zip' } })).toContain('不认');
    expect(bad({ sha256: '' })).toContain('install.sha256 是空串');
  });

  it('bin 的 install 也可以是一个 npm 包（命令由包提供，装进隔离运行时）', () => {
    expect(
      errorsOf({
        kind: 'bin',
        name: 'gitops',
        purpose: '平台命令',
        install: {
          kind: 'npm',
          package: 'opencli-workflow',
          registryEnv: 'ACME_REGISTRY',
          registryDefault: 'https://registry.test/',
        },
      }),
    ).toEqual([]);

    expect(errorsOf({ kind: 'bin', name: 'x', purpose: 'p', install: { kind: 'npm' } }).join(' ')).toContain(
      'install.package 没写',
    );
    expect(
      errorsOf({
        kind: 'bin',
        name: 'x',
        purpose: 'p',
        install: { kind: 'npm', package: 'x', registryDefault: 'ftp://x' },
      }).join(' '),
    ).toContain('registryDefault 要是 http(s):// 或 file:// 的源地址');
  });

  it('bin / env 写了 sources → 红（没有安装路径）', () => {
    expect(errorsOf({ kind: 'bin', name: 'x', purpose: '测试', sources: [npm] }).join(' ')).toContain(
      '不支持 sources',
    );
    expect(errorsOf({ kind: 'env', name: 'X', purpose: '测试', sources: [npm] }).join(' ')).toContain(
      '不支持 sources',
    );
  });

  it('lib 只认 npm 源；sources 空数组 → 红（不代装就整条删掉）', () => {
    expect(errorsOf({ ...base, sources: [{ kind: 'git', url: 'github:acme/demo' }] }).join(' ')).toContain(
      '只支持 npm',
    );
    expect(errorsOf({ ...base, sources: [] }).join(' ')).toContain('空数组');
  });

  it('必填项：purpose、extension.runtime、name、required 类型、id 空串', () => {
    expect(errorsOf({ ...base, purpose: '' }).join(' ')).toContain('purpose 没写');
    expect(errorsOf({ kind: 'extension', name: 'x', purpose: '测试' }).join(' ')).toContain('runtime 没写');
    expect(errorsOf({ ...base, name: '' }).join(' ')).toContain('name 没写');
    expect(errorsOf({ ...base, required: 'yes' }).join(' ')).toContain('required 要是布尔');
    expect(errorsOf({ ...base, id: '' }).join(' ')).toContain('id 是空串');
  });

  it('lib 声明 runs（会自己起运行时的命令）→ 过；写歪了判红并点名', () => {
    expect(errorsOf({ ...base, runs: ['opencli'] })).toEqual([]);
    expect(errorsOf({ ...base, runs: 'opencli' }).join(' ')).toContain('.runs 要是数组');
    expect(errorsOf({ ...base, runs: [] }).join(' ')).toContain('空数组');
    expect(errorsOf({ ...base, runs: [''] }).join(' ')).toContain('空字符串');
    expect(errorsOf({ ...base, runs: ['opencli', 'opencli'] }).join(' ')).toContain('重复');
  });

  it('★ need 内未知字段只是警告；x- 前缀直接忽略（不为可选字段升协议版本）', () => {
    const read = needProblemsOf('demo', { ...base, future: 1, 'x-vendor': true }, 0);
    expect(read.errors).toEqual([]);
    expect(read.warnings.join(' ')).toContain('不认识的字段 future');
    expect(read.warnings.join(' ')).not.toContain('x-vendor');
  });

  it('★ 落后判定只认 outdated 与 unsatisfied', () => {
    expect(['outdated', 'unsatisfied'].every((status) => needBehindOf(status as never))).toBe(true);
    expect(['ok', 'missing', 'unchecked'].some((status) => needBehindOf(status as never))).toBe(false);
  });

  it('没写 needs → 空表不报', () => {
    expect(needsProblemsOf('demo', undefined)).toEqual({ errors: [], warnings: [] });
  });
});
