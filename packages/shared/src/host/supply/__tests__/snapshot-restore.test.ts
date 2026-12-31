import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  carryEntryOf,
  entryIntact,
  entrySnapshotOf,
  forwardProblemOf,
  generationLinkTarget,
  linkDirAt,
  linkEntryOf,
  pointerEntryOf,
  realDirAt,
  relinkTo,
  restoreEntry,
} from '../release/snapshot-restore.js';

const roots: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-snapshot-restore-'));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('snapshot restore：四格 kind 与两个 adapter', () => {
  it('symlink：有 target 走注入 link；缺 target 报同一句错', () => {
    const root = tempRoot();
    const path = join(root, 'profile', 'node_modules', '@dsh-workbench', 'core');
    const target = join(root, 'versions', '1.5.0', 'node_modules', '@dsh-workbench', 'core');
    mkdirSync(target, { recursive: true });
    const calls: { readonly target: string; readonly path: string }[] = [];
    const strictErrors: string[] = [];
    restoreEntry(
      { role: 'link', kind: 'symlink', pkg: '@dsh-workbench/core', path, target },
      {
        link: (linkTarget, linkPath) => calls.push({ target: linkTarget, path: linkPath }),
        onError: (message) => strictErrors.push(message),
      },
    );
    expect(strictErrors).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.path).toBe(path);
    expect(resolve(dirname(path), calls[0]?.target ?? '')).toBe(target);

    const lenientErrors: string[] = [];
    restoreEntry(
      { role: 'link', kind: 'symlink', pkg: '@dsh-workbench/core', path, target },
      {
        link: () => {},
        onError: (message) => lenientErrors.push(message),
      },
    );
    expect(lenientErrors).toEqual([]);

    restoreEntry({
      role: 'link',
      kind: 'symlink',
      pkg: '@dsh-workbench/core',
      path,
    }, {
      onError: (message) => strictErrors.push(message),
    });
    expect(strictErrors).toEqual(['快照里没有原来指向哪']);

    expect(() =>
      restoreEntry({ role: 'link', kind: 'symlink', pkg: '@dsh-workbench/core', path }, { onError: () => {} }),
    ).not.toThrow();
  });

  it('missing：两个 adapter 都删掉现场，空位也不报错', () => {
    const root = tempRoot();
    const path = join(root, 'gone');
    writeFileSync(path, 'x', 'utf8');
    const errors: string[] = [];
    restoreEntry({ role: 'link', kind: 'missing', pkg: 'pkg', path }, { onError: (message) => errors.push(message) });
    expect(existsSync(path)).toBe(false);
    expect(errors).toEqual([]);

    const other = join(root, 'gone-2');
    writeFileSync(other, 'x', 'utf8');
    expect(() => restoreEntry({ role: 'link', kind: 'missing', pkg: 'pkg', path: other }, { onError: () => {} })).not.toThrow();
    expect(existsSync(other)).toBe(false);
    expect(() =>
      restoreEntry({ role: 'link', kind: 'missing', pkg: 'pkg', path: join(root, 'never') }, { onError: () => {} }),
    ).not.toThrow();
  });

  it('dir：真目录不动；同版链接走注入 link 且两个 adapter 都不外抛', () => {
    const root = tempRoot();
    const real = join(root, 'real');
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'keep'), 'x', 'utf8');
    const calls: string[] = [];
    restoreEntry(
      { role: 'link', kind: 'dir', pkg: 'pkg', path: real },
      {
        link: (target, path) => calls.push(`${target}:${path}`),
        onError: () => {},
      },
    );
    expect(existsSync(join(real, 'keep'))).toBe(true);
    expect(calls).toEqual([]);

    const versionDir = join(root, 'versions', '1.5.0');
    const versionTarget = join(versionDir, 'node_modules', 'pkg');
    mkdirSync(versionTarget, { recursive: true });
    const path = join(root, 'profile', 'node_modules', 'pkg');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'old', 'utf8');
    const fallbackCalls: { readonly target: string; readonly path: string }[] = [];
    restoreEntry(
      { role: 'link', kind: 'dir', pkg: 'pkg', path, versionTarget },
      { link: (target, linkPath) => fallbackCalls.push({ target, path: linkPath }), onError: () => {} },
    );
    expect(existsSync(path)).toBe(false);
    expect(resolve(dirname(path), fallbackCalls[0]?.target ?? '')).toBe(versionTarget);

    const failing = join(root, 'profile', 'node_modules', 'pkg-2');
    mkdirSync(dirname(failing), { recursive: true });
    writeFileSync(failing, 'old', 'utf8');
    const strictErrors: string[] = [];
    restoreEntry(
      { role: 'link', kind: 'dir', pkg: 'pkg', path: failing, versionTarget },
      {
        link: () => {
          throw new Error('link 坏了');
        },
        onError: (message) => strictErrors.push(message),
      },
    );
    expect(strictErrors).toEqual(['link 坏了']);
    expect(() =>
      restoreEntry(
        { role: 'link', kind: 'dir', pkg: 'pkg', path: failing, versionTarget },
        {
          link: () => {
            throw new Error('link 坏了');
          },
          onError: () => {},
        },
      ),
    ).not.toThrow();
  });

  it('other：严格与尽力都得到一个结论，不外抛', () => {
    const root = tempRoot();
    const path = join(root, 'site');
    writeFileSync(path, 'x', 'utf8');
    const strictErrors: string[] = [];
    restoreEntry({ role: 'link', kind: 'other', pkg: 'pkg', path }, { onError: (message) => strictErrors.push(message) });
    expect(strictErrors).toEqual(['现场那条既不是链接也不是目录']);
    expect(existsSync(path)).toBe(true);

    const lenientErrors: string[] = [];
    expect(() =>
      restoreEntry({ role: 'link', kind: 'other', pkg: 'pkg', path }, { onError: (message) => lenientErrors.push(message) }),
    ).not.toThrow();
    expect(lenientErrors).toEqual(['现场那条既不是链接也不是目录']);
  });

  it('carry：搬回而不是复制；to 没了报错；已经是实目录就不动', () => {
    const root = tempRoot();
    const from = join(root, 'profile', 'node_modules', 'pkg');
    const to = join(root, 'versions', '1.5.0', 'node_modules', 'pkg');
    mkdirSync(to, { recursive: true });
    writeFileSync(join(to, 'package.json'), '{"version":"1.5.0"}', 'utf8');
    const errors: string[] = [];
    restoreEntry(carryEntryOf({ pkg: 'pkg', from, to }), { onError: (message) => errors.push(message) });
    expect(errors).toEqual([]);
    expect(JSON.parse(readFileSync(join(from, 'package.json'), 'utf8'))).toEqual({ version: '1.5.0' });
    expect(existsSync(to)).toBe(false);

    const missingFrom = join(root, 'profile', 'node_modules', 'missing');
    const missingTo = join(root, 'versions', '1.5.0', 'node_modules', 'missing');
    const strictErrors: string[] = [];
    restoreEntry(carryEntryOf({ pkg: 'missing', from: missingFrom, to: missingTo }), {
      onError: (message) => strictErrors.push(message),
    });
    expect(strictErrors).toEqual(['搬走的目录找不到了']);
    expect(() =>
      restoreEntry(carryEntryOf({ pkg: 'missing', from: missingFrom, to: missingTo }), { onError: () => {} }),
    ).not.toThrow();

    const keptFrom = join(root, 'profile', 'node_modules', 'kept');
    const keptTo = join(root, 'versions', '1.5.0', 'node_modules', 'kept');
    mkdirSync(keptFrom, { recursive: true });
    writeFileSync(join(keptFrom, 'keep'), 'x', 'utf8');
    mkdirSync(keptTo, { recursive: true });
    restoreEntry(carryEntryOf({ pkg: 'kept', from: keptFrom, to: keptTo }), { onError: () => {} });
    expect(existsSync(join(keptFrom, 'keep'))).toBe(true);
    expect(existsSync(keptTo)).toBe(true);
  });
});

describe('snapshot restore：完好判定与换新版前置读同一张表', () => {
  it('entryIntact 覆盖 symlink · missing · dir · other · carry', () => {
    const root = tempRoot();
    const target = join(root, 'target');
    mkdirSync(target, { recursive: true });
    const path = join(root, 'link');
    expect(entryIntact({ role: 'link', kind: 'symlink', pkg: 'pkg', path, target })).toBe(true);
    expect(entryIntact({ role: 'link', kind: 'symlink', pkg: 'pkg', path, target: join(root, 'missing') })).toBe(false);
    expect(entryIntact({ role: 'link', kind: 'symlink', pkg: 'pkg', path })).toBe(false);
    expect(entryIntact({ role: 'link', kind: 'missing', pkg: 'pkg', path })).toBe(true);
    expect(entryIntact({ role: 'link', kind: 'other', pkg: 'pkg', path })).toBe(false);

    const real = join(root, 'real');
    mkdirSync(real, { recursive: true });
    expect(entryIntact({ role: 'link', kind: 'dir', pkg: 'pkg', path: real })).toBe(true);
    expect(entryIntact({ role: 'pointer', kind: 'dir', path: real })).toBe(true);
    const versionTarget = join(root, 'version-pkg');
    mkdirSync(versionTarget, { recursive: true });
    expect(entryIntact({ role: 'link', kind: 'dir', pkg: 'pkg', path, versionTarget })).toBe(true);
    expect(entryIntact({ role: 'link', kind: 'dir', pkg: 'pkg', path, versionTarget: join(root, 'gone') })).toBe(false);

    const carry = { pkg: 'pkg', from: join(root, 'from'), to: join(root, 'to') };
    expect(entryIntact({ role: 'link', kind: 'dir', pkg: 'pkg', path, carry })).toBe(false);
    mkdirSync(carry.to, { recursive: true });
    expect(entryIntact({ role: 'link', kind: 'dir', pkg: 'pkg', path, carry })).toBe(true);
    expect(entryIntact(carryEntryOf(carry))).toBe(true);
    expect(entryIntact(carryEntryOf({ pkg: 'pkg', from: join(root, 'a'), to: join(root, 'b') }))).toBe(false);
  });

  it('forwardProblemOf 对 pointer 与 link 给各自的结论', () => {
    expect(forwardProblemOf({ role: 'pointer', kind: 'dir', path: '/p' })).toBe('换新版的指针现场不是链接，不敢覆盖');
    expect(forwardProblemOf({ role: 'pointer', kind: 'other', path: '/p' })).toBe('换新版的指针现场不是链接，不敢覆盖');
    expect(forwardProblemOf({ role: 'link', kind: 'other', pkg: '@dsh-workbench/core', path: '/p' })).toBe(
      '@dsh-workbench/core：现场那条既不是链接也不是目录',
    );
    expect(forwardProblemOf({ role: 'link', kind: 'dir', pkg: 'pkg', path: '/p' })).toBeUndefined();
    expect(forwardProblemOf({ role: 'pointer', kind: 'symlink', path: '/p', target: '/t' })).toBeUndefined();
    expect(forwardProblemOf({ role: 'pointer', kind: 'missing', path: '/p' })).toBeUndefined();
  });

  it('linkEntryOf 带出 carry 与同版回退目录', () => {
    const root = tempRoot();
    const versionDir = join(root, 'versions', '1.5.0');
    const versionTarget = join(versionDir, 'node_modules', 'pkg');
    mkdirSync(versionTarget, { recursive: true });
    const path = join(root, 'profile', 'node_modules', 'pkg');
    const carry = { pkg: 'pkg', from: path, to: join(root, 'versions', '1.4.0', 'node_modules', 'pkg') };
    const link = { pkg: 'pkg', path, kind: 'dir' as const };
    const same = linkEntryOf({ from: '1.5.0', to: '1.5.0', versionDir, carry: [] }, link);
    expect(same.versionTarget).toBe(versionTarget);
    expect(entryIntact(same)).toBe(true);

    const switching = linkEntryOf({ from: '1.4.0', to: '1.5.0', versionDir, carry: [carry] }, link);
    expect(switching.versionTarget).toBeUndefined();
    expect(switching.carry).toEqual(carry);
    expect(entryIntact(switching)).toBe(false);
  });

  it('pointerEntryOf 与 carryEntryOf 保留快照字段', () => {
    expect(pointerEntryOf({ path: '/pointer', kind: 'symlink', target: '../old' })).toEqual({
      role: 'pointer',
      kind: 'symlink',
      path: '/pointer',
      target: '../old',
    });
    expect(pointerEntryOf({ path: '/pointer', kind: 'missing' })).toEqual({
      role: 'pointer',
      kind: 'missing',
      path: '/pointer',
    });
    expect(carryEntryOf({ pkg: 'pkg', from: '/from', to: '/to' })).toEqual({
      role: 'carry',
      kind: 'carry',
      pkg: 'pkg',
      path: '/from',
      from: '/from',
      to: '/to',
    });
  });
});

describe('snapshot restore：entrySnapshotOf 现场矩阵与还原表同口径', () => {
  it('kind 与 target 由现场一次读出，目录探针各认自己的形状', () => {
    const root = tempRoot();
    const target = join(root, 'target');
    mkdirSync(target, { recursive: true });
    const link = join(root, 'link');
    symlinkSync(target, link, 'junction');
    const file = join(root, 'file');
    writeFileSync(file, 'x', 'utf8');
    const missing = join(root, 'missing');

    expect(entrySnapshotOf(link)).toEqual({ kind: 'symlink', target });
    expect(entrySnapshotOf(target)).toEqual({ kind: 'dir' });
    expect(entrySnapshotOf(file)).toEqual({ kind: 'other' });
    expect(entrySnapshotOf(missing)).toEqual({ kind: 'missing' });

    expect(realDirAt(target)).toBe(true);
    expect(realDirAt(link)).toBe(false);
    expect(realDirAt(file)).toBe(false);
    expect(realDirAt(missing)).toBe(false);

    expect(linkDirAt(link)).toBe(true);
    expect(linkDirAt(target)).toBe(false);
    expect(linkDirAt(file)).toBe(false);
    expect(linkDirAt(missing)).toBe(false);

    expect(entryIntact({ role: 'link', pkg: 'pkg', path: link, ...entrySnapshotOf(link) })).toBe(true);
    expect(entryIntact({ role: 'link', pkg: 'pkg', path: target, ...entrySnapshotOf(target) })).toBe(true);
    expect(entryIntact({ role: 'link', pkg: 'pkg', path: file, ...entrySnapshotOf(file) })).toBe(false);
    expect(entryIntact({ role: 'link', pkg: 'pkg', path: missing, ...entrySnapshotOf(missing) })).toBe(true);
  });
});

describe('snapshot restore：默认 link 与链接目标', () => {
  it('默认 link 经 relinkTo 幂等，目标换了就改指过去', () => {
    const root = tempRoot();
    const pointer = join(root, 'profile', '.dsh-workbench', 'current');
    const first = join(root, 'versions', '1.5.0');
    const second = join(root, 'versions', '1.6.0');
    mkdirSync(first, { recursive: true });
    mkdirSync(second, { recursive: true });
    mkdirSync(dirname(pointer), { recursive: true });
    const linkTarget = process.platform === 'win32' ? first : relative(dirname(pointer), first);
    symlinkSync(linkTarget, pointer, 'junction');
    const ino = lstatSync(pointer).ino;

    relinkTo(pointer, first);
    expect(lstatSync(pointer).ino).toBe(ino);

    restoreEntry({ role: 'pointer', kind: 'symlink', path: pointer, target: first });
    expect(resolve(dirname(pointer), readlinkSync(pointer))).toBe(first);

    relinkTo(pointer, second);
    expect(resolve(dirname(pointer), readlinkSync(pointer))).toBe(second);
    if (process.platform === 'win32') expect(readlinkSync(pointer)).toBe(second);
    else expect(readlinkSync(pointer).startsWith('/')).toBe(false);
  });

  it('generationLinkTarget 在 POSIX 写相对目标，在 Windows 写绝对目标', () => {
    const path = '/profile/node_modules/pkg';
    const target = '/versions/1.5.0/node_modules/pkg';
    const linkTarget = generationLinkTarget(path, target);
    if (process.platform === 'win32') expect(linkTarget).toBe(target);
    else expect(linkTarget).toBe(relative(dirname(path), target));
  });
});
