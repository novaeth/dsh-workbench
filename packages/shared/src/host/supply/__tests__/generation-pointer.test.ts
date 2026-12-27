import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GENERATION_POINTER_DIR,
  GENERATION_POINTER_NAME,
  generationPointerPath,
  generationPointerSpec,
  generationPointerTarget,
  isGenerationPointerSpec,
} from '../release/generation-pointer.js';
import { generationMatchesInstalled, isManagedLinkSpec, rosterOf } from '../install/installed-module.js';

const roots: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-pointer-'));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function pointAt(profileDir: string, target: string): void {
  mkdirSync(join(profileDir, GENERATION_POINTER_DIR), { recursive: true });
  const pointer = generationPointerPath(profileDir);
  const linkTarget = process.platform === 'win32' ? target : relative(dirname(pointer), target);
  symlinkSync(linkTarget, pointer, 'junction');
}

describe('generation pointer', () => {
  it('路径与 spec 是稳定的：不带版本号', () => {
    const profileDir = join(tempRoot(), 'profiles', 'workbench');
    expect(generationPointerPath(profileDir)).toBe(join(profileDir, GENERATION_POINTER_DIR, GENERATION_POINTER_NAME));
    expect(generationPointerSpec('@dsh-workbench/core')).toBe(
      'link:.dsh-workbench/current/node_modules/@dsh-workbench/core',
    );
  });

  it('只认指针形态的 spec，不把别的 link 认进来', () => {
    expect(isGenerationPointerSpec(generationPointerSpec('@dsh-workbench/core'))).toBe(true);
    expect(isGenerationPointerSpec('link:./.dsh-workbench/current/node_modules/@dsh-workbench/core')).toBe(true);
    expect(isGenerationPointerSpec('link:../../workbench/versions/1.5.0/node_modules/@dsh-workbench/core')).toBe(false);
    expect(isGenerationPointerSpec('link:../../somewhere/dsh-workbench/packages/core')).toBe(false);
    expect(isGenerationPointerSpec('^1.5.0')).toBe(false);
  });

  it('读得出指针目标，目标没了也照样返回路径', () => {
    const root = tempRoot();
    const profileDir = join(root, 'profiles', 'workbench');
    const target = join(root, 'workbench', 'versions', '1.5.0');
    mkdirSync(target, { recursive: true });
    pointAt(profileDir, target);
    expect(generationPointerTarget(profileDir)).toBe(target);

    rmSync(target, { recursive: true, force: true });
    expect(generationPointerTarget(profileDir)).toBe(target);
  });

  it('不是链接时读不出目标', () => {
    const profileDir = join(tempRoot(), 'profiles', 'workbench');
    mkdirSync(generationPointerPath(profileDir), { recursive: true });
    expect(generationPointerTarget(profileDir)).toBeUndefined();
  });

  it('指针 spec 不会被判成本地开发副本', () => {
    const root = tempRoot();
    const profileDir = join(root, 'profiles', 'workbench');
    const pkgDir = join(profileDir, 'node_modules', '@dsh-workbench', 'core');
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: '@dsh-workbench/core', version: '1.5.0' }));
    writeFileSync(
      join(profileDir, 'package.json'),
      JSON.stringify({ dependencies: { '@dsh-workbench/core': generationPointerSpec('@dsh-workbench/core') } }),
    );

    const read = rosterOf(profileDir).packageOf('@dsh-workbench/core').profilePackage;

    expect(read?.version).toBe('1.5.0');
    expect(read?.local).toBeUndefined();
  });

  it('只有装的那一代和正在跑的那一代相同才允许对齐', () => {
    const root = tempRoot();
    const profileDir = join(root, 'profiles', 'workbench');
    const pkgDir = join(profileDir, 'node_modules', '@dsh-workbench', 'core');
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: '@dsh-workbench/core', version: '1.5.0' }));
    mkdirSync(join(root, 'workbench', 'versions', '1.5.0'), { recursive: true });
    mkdirSync(join(root, 'workbench', 'versions', '1.6.0'), { recursive: true });

    expect(generationMatchesInstalled(profileDir, join(root, 'workbench', 'versions', '1.5.0'))).toBe(true);
    expect(generationMatchesInstalled(profileDir, join(root, 'workbench', 'versions', '1.6.0'))).toBe(false);
    expect(generationMatchesInstalled(join(root, 'profiles', 'missing'), join(root, 'workbench', 'versions', '1.5.0'))).toBe(false);
  });

  it('托管判定：指针与版本目录链接都算，仓库链接不算', () => {
    const root = tempRoot();
    const versionsDir = join(root, 'workbench', 'versions');
    const profileDir = join(root, 'profiles', 'workbench');
    mkdirSync(versionsDir, { recursive: true });
    expect(isManagedLinkSpec(generationPointerSpec('@dsh-workbench/core'), versionsDir, profileDir)).toBe(true);
    expect(
      isManagedLinkSpec(
        'link:../../workbench/versions/1.5.0/node_modules/@dsh-workbench/core',
        versionsDir,
        profileDir,
      ),
    ).toBe(true);
    expect(
      isManagedLinkSpec('link:../../somewhere/dsh-workbench/packages/core', versionsDir, profileDir),
    ).toBe(false);
  });
});
