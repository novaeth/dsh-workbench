import { describe, expect, it } from 'vitest';

import { human, installOf } from '../release/release-report.mjs';

function linesOf(summary) {
  const lines = [];
  human((line) => lines.push(line), summary);
  return lines;
}

describe('发布报告输出', () => {
  it('local 只输出一句不发布说明', () => {
    expect(
      linesOf({
        ok: true,
        target: 'local',
        name: '@demo/probe',
        version: '0.1.0',
        changes: [],
        install: '',
      }),
    ).toEqual(['未发布，保留在本机。']);
  });

  it('preflight 输出通过行与可选的包内容', () => {
    expect(
      linesOf({
        ok: true,
        preflight: true,
        target: 'team',
        name: '@demo/probe',
        version: '0.1.0',
        files: ['client.js', 'dist/host.js'],
      }),
    ).toEqual([
      '✔ 发布前检查通过：@demo/probe@0.1.0 → team（未写入任何内容）',
      '  包内容：client.js · dist/host.js',
    ]);
    expect(
      linesOf({
        ok: true,
        preflight: true,
        target: 'team',
        name: '@demo/probe',
        version: '0.1.0',
      }),
    ).toEqual(['✔ 发布前检查通过：@demo/probe@0.1.0 → team（未写入任何内容）']);
  });

  it('dry-run 输出变更、包内容、市场索引、安装与未写入说明', () => {
    expect(
      linesOf({
        ok: true,
        dryRun: true,
        target: 'tarball',
        name: '@demo/probe',
        version: '0.1.0',
        changes: ['author ← --author', 'version → 0.1.0'],
        files: ['client.js', 'dist/host.js'],
        install: 'dsh plugin --profile workbench add /tmp/demo-0.1.0.tgz',
        market: {
          planned: true,
          url: 'https://git.example.com/market.git',
          entry: '@demo/probe@0.1.0',
        },
      }),
    ).toEqual([
      '○ 仅预览（dry-run）：@demo/probe@0.1.0 → tarball',
      '  将修改：author ← --author；version → 0.1.0',
      '  包内容：client.js · dist/host.js',
      '  将更新市场索引：https://git.example.com/market.git → @demo/probe@0.1.0',
      '  安装：dsh plugin --profile workbench add /tmp/demo-0.1.0.tgz',
      '  未写入任何内容',
    ]);
    expect(
      linesOf({
        ok: true,
        dryRun: true,
        target: 'team',
        name: '@demo/probe',
        version: '0.1.0',
        changes: [],
        install: '',
      }),
    ).toEqual(['○ 仅预览（dry-run）：@demo/probe@0.1.0 → team', '  未写入任何内容']);
  });

  it('market 输出产物、commit、变更、包内容、安装与核对说明', () => {
    expect(
      linesOf({
        ok: true,
        verified: true,
        target: 'market',
        name: '@demo/probe',
        version: '0.1.0',
        changes: ['标签 ← 发布编排 · 构建状态'],
        files: ['client.js'],
        install:
          'dsh plugin --profile workbench add git+https://git.example.com/market.git#abcdef1234567890&path:/artifacts/@demo/probe',
        market: {
          url: 'https://git.example.com/market.git',
          branch: 'main',
          path: '/artifacts/@demo/probe',
          commit: 'abcdef1234567890',
          commits: 2,
        },
      }),
    ).toEqual([
      '✔ 已发布 @demo/probe@0.1.0 → https://git.example.com/market.git（main）',
      '  产物：artifacts/@demo/probe · commit abcdef1',
      '  提交：产物与索引条目两个 commit 均已推送',
      '  已修改：标签 ← 发布编排 · 构建状态',
      '  包内容：client.js',
      '  安装：dsh plugin --profile workbench add git+https://git.example.com/market.git#abcdef1234567890&path:/artifacts/@demo/probe',
      '  已从仓库侧核对产物',
    ]);
    expect(
      linesOf({
        ok: true,
        verified: true,
        target: 'market',
        name: '@demo/probe',
        version: '0.1.0',
        changes: [],
        install: 'dsh plugin --profile workbench add git+https://git.example.com/market.git#abcdef&path:/artifacts/@demo/probe',
        market: {
          url: 'https://git.example.com/market.git',
          path: '/artifacts/@demo/probe',
          commit: 'abcdef',
          commits: 2,
        },
      }),
    ).toEqual([
      '✔ 已发布 @demo/probe@0.1.0 → https://git.example.com/market.git（默认分支）',
      '  产物：artifacts/@demo/probe · commit abcdef',
      '  提交：产物与索引条目两个 commit 均已推送',
      '  安装：dsh plugin --profile workbench add git+https://git.example.com/market.git#abcdef&path:/artifacts/@demo/probe',
      '  已从仓库侧核对产物',
    ]);
  });

  it('其他出口按目标输出位置、市场索引与安装行', () => {
    const base = {
      ok: true,
      verified: true,
      target: 'tarball',
      name: '@demo/probe',
      version: '0.1.0',
      changes: ['version → 0.1.0'],
      files: ['client.js'],
      file: '/tmp/demo-0.1.0.tgz',
      install: 'dsh plugin --profile workbench add /tmp/demo-0.1.0.tgz',
      market: { updated: false, reason: 'tarball 不进入市场索引' },
    };
    expect(linesOf(base)).toEqual([
      '✔ 已发布 @demo/probe@0.1.0 → /tmp/demo-0.1.0.tgz',
      '  已修改：version → 0.1.0',
      '  包内容：client.js',
      '  市场索引未更新：tarball 不进入市场索引',
      '  安装：dsh plugin --profile workbench add /tmp/demo-0.1.0.tgz',
      '  已从发布出口核对包内容',
    ]);
    expect(
      linesOf({
        ...base,
        target: 'git',
        git: { url: 'https://github.com/demo/probe.git', tag: 'probe@0.1.0' },
        changes: [],
        files: undefined,
        market: {
          updated: true,
          url: 'https://git.example.com/market.git',
          branch: 'main',
          entry: '@demo/probe@0.1.0',
        },
      }),
    ).toEqual([
      '✔ 已发布 @demo/probe@0.1.0 → https://github.com/demo/probe.git（tag probe@0.1.0）',
      '  市场索引：https://git.example.com/market.git（main） · @demo/probe@0.1.0',
      '  安装：dsh plugin --profile workbench add /tmp/demo-0.1.0.tgz',
      '  已从发布出口核对包内容',
    ]);
    expect(
      linesOf({
        ...base,
        target: 'team',
        registry: 'https://npm.demo.test/',
        changes: [],
        files: undefined,
        market: undefined,
        install: 'dsh plugin --profile workbench add @demo/probe@0.1.0',
      }),
    ).toEqual([
      '✔ 已发布 @demo/probe@0.1.0 → https://npm.demo.test/',
      '  安装：dsh plugin --profile workbench add @demo/probe@0.1.0',
      '  已从发布出口核对包内容',
    ]);
  });
});

describe('发布报告里的安装串', () => {
  it('git 目标：scp 规范成 https，tag 进 spec，packagePath 为 . 时省略 path', () => {
    const info = {
      kind: 'git',
      url: 'git@host:org/repo.git',
      tagOf: (version) => `probe-${version}`,
      packagePath: 'packages/probe',
    };
    expect(installOf(info, '@demo/probe', '0.1.0')).toBe(
      'dsh plugin --profile workbench add git+https://host/org/repo.git#probe-0.1.0&path:/packages/probe',
    );
    expect(installOf({ ...info, packagePath: '.' }, '@demo/probe', '0.1.0')).toBe(
      'dsh plugin --profile workbench add git+https://host/org/repo.git#probe-0.1.0',
    );
  });
});
