import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { marketSourceKey } from '@dsh-workbench/shared/host-internal/supply';
import { marketPublishedVersions } from '../market/market-index.mjs';
import { NeedsUser, ReleaseError, runRelease } from '../release/release.mjs';

const roots = [];
const saved = {
  workbench: process.env.DSH_WORKBENCH_HOME,
  release: process.env.DSH_WB_RELEASE_HOME,
};

beforeEach(() => {
  delete process.env.DSH_WORKBENCH_HOME;
  delete process.env.DSH_WB_RELEASE_HOME;
});

afterEach(() => {
  if (saved.workbench === undefined) delete process.env.DSH_WORKBENCH_HOME;
  else process.env.DSH_WORKBENCH_HOME = saved.workbench;
  if (saved.release === undefined) delete process.env.DSH_WB_RELEASE_HOME;
  else process.env.DSH_WB_RELEASE_HOME = saved.release;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function sourceOf() {
  return {
    id: 'team',
    label: '团队',
    kind: 'git',
    url: 'https://git.example.com/wb/market.git',
    ref: 'main',
    policy: 'artifacts-in-repo',
  };
}

function writeSources(home) {
  const file = join(home, 'workbench', 'market-index', 'sources.json');
  mkdirSync(join(home, 'workbench', 'market-index'), { recursive: true });
  writeFileSync(file, JSON.stringify({ sources: [sourceOf()], selected: 'team' }));
}

function writeMarket(home, versions) {
  writeSources(home);
  const source = sourceOf();
  const worktree = join(
    home,
    'workbench',
    'market-index',
    marketSourceKey({ kind: 'git', url: source.url, ref: source.ref }),
    'worktree',
  );
  mkdirSync(worktree, { recursive: true });
  writeFileSync(
    join(worktree, 'market.json'),
    JSON.stringify({
      format: 1,
      plugins:
        versions.length === 0
          ? []
          : [
              {
                name: '@t/demo',
                versions: versions.map((version) => ({ version, source: { type: 'npm' } })),
              },
            ],
    }),
  );
}

function parsedSourceOf(rawPath) {
  const trimmed = String(rawPath ?? '').trim();
  return trimmed === '' ? sourceOf() : { ...sourceOf(), path: trimmed };
}

function writeSourcesWithPath(home, rawPath) {
  const source = { ...sourceOf(), ...(rawPath === undefined ? {} : { path: rawPath }) };
  const file = join(home, 'workbench', 'market-index', 'sources.json');
  mkdirSync(join(home, 'workbench', 'market-index'), { recursive: true });
  writeFileSync(file, JSON.stringify({ sources: [source], selected: 'team' }));
}

function entryOf(name, versions) {
  return { name, versions: versions.map((version) => ({ version, source: { type: 'npm' } })) };
}

function sceneWithMarket({ path = '', files = {}, dirs = [] } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'wb-release-version-'));
  roots.push(base);
  const root = join(base, 'module');
  const home = join(base, 'home');
  const out = join(base, 'out');
  mkdirSync(root, { recursive: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: '@t/demo', version: '1.8.0', dsh: { workbench: { unit: 'demo' } } }),
  );
  writeSourcesWithPath(home, path);
  const source = parsedSourceOf(path);
  const worktree = join(home, 'workbench', 'market-index', marketSourceKey(source), 'worktree');
  mkdirSync(worktree, { recursive: true });
  for (const dir of dirs) mkdirSync(join(worktree, dir), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    const target = join(worktree, ...rel.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return { root, home, out };
}

function sceneOf({ version = '1.8.0', marketVersions } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'wb-release-version-'));
  roots.push(base);
  const root = join(base, 'module');
  const home = join(base, 'home');
  const out = join(base, 'out');
  mkdirSync(root, { recursive: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: '@t/demo',
      version,
      dsh: { workbench: { unit: 'demo' } },
    }),
  );
  if (marketVersions === null) writeSources(home);
  else if (marketVersions !== undefined) writeMarket(home, marketVersions);
  return { root, home, out };
}

function fakeExec() {
  return (command, argv) => {
    if (command === 'git' && argv.includes('clone')) {
      return { status: 1, stdout: '', stderr: 'no worktree' };
    }
    return { status: 0, stdout: '', stderr: '' };
  };
}

function tarballOf(scene, version) {
  writeFileSync(join(scene.out, `t-demo-${version}.tgz`), '');
}

async function runOf(scene, args) {
  return runRelease({
    root: scene.root,
    home: scene.home,
    args: ['--target', 'tarball', '--out', scene.out, ...args],
    exec: fakeExec(),
  });
}

async function changelogVersionOf(scene, args) {
  try {
    await runOf(scene, args);
  } catch (error) {
    if (error instanceof NeedsUser && error.step === 'changelog') return error.extra.version;
    throw error;
  }
  throw new Error('应当停在更新日志闸');
}

async function failureOf(scene, args) {
  try {
    await runOf(scene, args);
  } catch (error) {
    return error;
  }
  throw new Error('应当拒绝发布');
}

describe('发布版本决策', () => {
  it('关键字按本地与市场最高中较高者起算', async () => {
    const scene = sceneOf({ version: '1.8.0', marketVersions: ['1.9.0', '1.8.0'] });
    expect(await changelogVersionOf(scene, ['--version', 'minor'])).toBe('1.10.0');
  });

  it('绝对版本必须严格高于市场最高且不低于本地', async () => {
    const market = sceneOf({ version: '1.8.0', marketVersions: ['1.9.0'] });
    const notAbove = await failureOf(market, ['--version', '1.9.0']);
    expect(notAbove).toBeInstanceOf(ReleaseError);
    expect(notAbove.message).toContain('不高于市场已发布最高版本 1.9.0');
    const local = sceneOf({ version: '2.0.0', marketVersions: ['1.8.0'] });
    const below = await failureOf(local, ['--version', '1.9.0']);
    expect(below).toBeInstanceOf(ReleaseError);
    expect(below.message).toContain('低于模块当前版本 2.0.0');
  });

  it('没给版本时自动升版：市场最高优先，本地更高时用本地', async () => {
    const market = sceneOf({ version: '1.8.0', marketVersions: ['1.9.0'] });
    expect(await changelogVersionOf(market, [])).toBe('1.9.1');
    const local = sceneOf({ version: '2.0.0', marketVersions: ['1.9.0'] });
    expect(await changelogVersionOf(local, [])).toBe('2.0.0');
  });

  it('自动升版跳过已占用的版本', async () => {
    const scene = sceneOf({ version: '1.8.0', marketVersions: ['1.9.0'] });
    tarballOf(scene, '1.9.1');
    expect(await changelogVersionOf(scene, [])).toBe('1.10.0');
  });

  it('目标版本被占用与 --version 非法文案保持', async () => {
    const scene = sceneOf({ version: '1.0.0' });
    tarballOf(scene, '1.0.1');
    const occupied = await failureOf(scene, ['--version', '1.0.1']);
    expect(occupied).toBeInstanceOf(ReleaseError);
    expect(occupied.message).toContain('1.0.1 已被占用 —— 请更换版本');
    const invalid = await failureOf(scene, ['--version', 'next']);
    expect(invalid).toBeInstanceOf(ReleaseError);
    expect(invalid.message).toContain('--version 仅接受 patch / minor / major / x.y.z');
  });

  it('自动升版全部占用时给出原有失败文案', async () => {
    const scene = sceneOf({ version: '1.0.0' });
    for (const version of ['1.0.0', '1.0.1', '1.1.0', '2.0.0']) tarballOf(scene, version);
    const failure = await failureOf(scene, []);
    expect(failure).toBeInstanceOf(ReleaseError);
    expect(failure.message).toContain('无法自动增加版本号 —— 请手动指定 --version');
  });

  it('市场事实不可得时按无已发布约束回退', async () => {
    const missingWorktree = sceneOf({ version: '1.8.0', marketVersions: null });
    expect(await changelogVersionOf(missingWorktree, ['--version', 'minor'])).toBe('1.9.0');
    const missingEntry = sceneOf({ version: '1.8.0', marketVersions: [] });
    expect(await changelogVersionOf(missingEntry, ['--version', 'minor'])).toBe('1.9.0');
  });

  it('市场事实读不出来时仍回退为空，并把原因交给可选的 warn', async () => {
    const missingWorktree = sceneOf({ version: '1.8.0', marketVersions: null });
    const warnings = [];
    const versions = await marketPublishedVersions({
      plan: { source: sourceOf() },
      exec: fakeExec(),
      home: missingWorktree.home,
      name: '@t/demo',
      warn: (message) => warnings.push(message),
    });
    expect(versions).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('索引仓库无法克隆');
  });

  it('索引目录按写入侧规则归一：空白 / 空串 / 首尾斜杠都读到同一份条目目录', async () => {
    const cases = [
      { raw: '  /custom/  ', dir: 'custom' },
      { raw: 'custom', dir: 'custom' },
      { raw: '', dir: 'market' },
      { raw: '   ', dir: 'market' },
      { raw: '///', dir: 'market' },
    ];
    for (const one of cases) {
      const scene = sceneWithMarket({
        path: one.raw,
        files: {
          [`${one.dir}/@t/demo.json`]: JSON.stringify(entryOf('@t/demo', ['1.9.0'])),
        },
      });
      expect(await changelogVersionOf(scene, ['--version', 'minor'])).toBe('1.10.0');
      expect(
        await marketPublishedVersions({
          plan: { source: parsedSourceOf(one.raw) },
          exec: fakeExec(),
          home: scene.home,
          name: '@t/demo',
        }),
      ).toEqual(['1.9.0']);
    }
  });

  it('entry 目录存在但为空时不回退 legacy', async () => {
    const scene = sceneWithMarket({
      path: '',
      dirs: ['market'],
      files: {
        'market.json': JSON.stringify({ format: 1, plugins: [entryOf('@t/demo', ['1.9.0'])] }),
      },
    });
    expect(await changelogVersionOf(scene, ['--version', 'minor'])).toBe('1.9.0');
    expect(
      await marketPublishedVersions({
        plan: { source: sourceOf() },
        exec: fakeExec(),
        home: scene.home,
        name: '@t/demo',
      }),
    ).toEqual([]);
  });

  it('目录与 legacy 都没有时按空索引处理，不产生 warn', async () => {
    const scene = sceneWithMarket();
    const warnings = [];
    expect(
      await marketPublishedVersions({
        plan: { source: sourceOf() },
        exec: fakeExec(),
        home: scene.home,
        name: '@t/demo',
        warn: (message) => warnings.push(message),
      }),
    ).toEqual([]);
    expect(warnings).toEqual([]);
    expect(await changelogVersionOf(scene, ['--version', 'minor'])).toBe('1.9.0');
  });

  it('坏条目与坏 legacy 仍变成 warn，并回退为空列表', async () => {
    const badEntry = sceneWithMarket({ files: { 'market/@t/demo.json': '{' } });
    const entryWarnings = [];
    expect(
      await marketPublishedVersions({
        plan: { source: sourceOf() },
        exec: fakeExec(),
        home: badEntry.home,
        name: '@t/demo',
        warn: (message) => entryWarnings.push(message),
      }),
    ).toEqual([]);
    expect(entryWarnings).toHaveLength(1);
    expect(entryWarnings[0]).toContain('market/ 里有不合规的条目');
    const badLegacy = sceneWithMarket({
      files: { 'market.json': JSON.stringify({ format: 2, plugins: [] }) },
    });
    const legacyWarnings = [];
    expect(
      await marketPublishedVersions({
        plan: { source: sourceOf() },
        exec: fakeExec(),
        home: badLegacy.home,
        name: '@t/demo',
        warn: (message) => legacyWarnings.push(message),
      }),
    ).toEqual([]);
    expect(legacyWarnings).toHaveLength(1);
    expect(legacyWarnings[0]).toContain('market.json 不合 format 1');
  });
});
