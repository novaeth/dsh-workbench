import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CORE_ARTIFACTS,
  SELF_UPDATE_PACKAGES,
  generationPointerSpec,
  generationPointerTarget,
} from '@dsh-workbench/shared/host-internal/supply';
import { adoptGeneration, installGeneration } from '../../../../../scripts/setup-generation-lib.mjs';

const V1 = '1.5.0';
const V2 = '1.6.0';
const roots: string[] = [];

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-setup-'));
  roots.push(dir);
  return dir;
}

function seedVersion(versionsDir: string, version: string): string {
  const dir = join(versionsDir, version);
  for (const pkg of SELF_UPDATE_PACKAGES) {
    const pkgDir = join(dir, 'node_modules', pkg);
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), `${JSON.stringify({ name: pkg, version })}\n`);
  }
  for (const artifact of CORE_ARTIFACTS) {
    const file = join(dir, 'node_modules', '@dsh-workbench', 'core', artifact);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, version);
  }
  return dir;
}

function profileWith(version: string, versionsDir: string): string {
  const root = dirname(versionsDir);
  const profile = join(root, 'profiles', 'workbench');
  mkdirSync(join(profile, 'node_modules', '@dsh-workbench'), { recursive: true });
  symlinkSync(
    join(versionsDir, version, 'node_modules', '@dsh-workbench', 'core'),
    join(profile, 'node_modules', '@dsh-workbench', 'core'),
    'junction',
  );
  writeFileSync(
    join(profile, 'package.json'),
    `${JSON.stringify({
      name: 'dsh-profile-workbench',
      private: true,
      dependencies: {
        '@dsh-workbench/core': `link:${relative(profile, join(versionsDir, version, 'node_modules', '@dsh-workbench', 'core')).split('\\').join('/')}`,
      },
    }, undefined, 2)}\n`,
  );
  return profile;
}

describe('setup 两段式：先装版本目录，再把 profile 对到指针', () => {
  it('★ 版本目录已经完整 → 不再跑 pnpm（不碰正在跑的那份）', async () => {
    const root = tempRoot();
    const versionsDir = join(root, 'versions');
    const versionDir = seedVersion(versionsDir, V1);
    const profile = profileWith(V1, versionsDir);
    let ran = 0;

    const result = await installGeneration({
      profileDir: profile,
      version: V1,
      workbenchHome: root,
      runPnpm: async () => {
        ran += 1;
      },
    });

    expect(ran).toBe(0);
    expect(result.ok).toBe(true);
    expect(result.coreDir).toBe(join(versionDir, 'node_modules', '@dsh-workbench', 'core'));
  });

  it('★ 往更旧的一代装 → 拒绝（退出码 3），一个字节不动', async () => {
    const root = tempRoot();
    const versionsDir = join(root, 'versions');
    seedVersion(versionsDir, V2);
    const profile = profileWith(V2, versionsDir);
    let ran = 0;

    const result = await installGeneration({
      profileDir: profile,
      version: V1,
      workbenchHome: root,
      runPnpm: async () => {
        ran += 1;
      },
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(3);
    expect(ran).toBe(0);
    expect(existsSync(join(versionsDir, V1))).toBe(false);
  });

  it('pnpm 装不成 → 如实报错，不返回一个假的 core 目录', async () => {
    const root = tempRoot();
    const versionsDir = join(root, 'versions');
    seedVersion(versionsDir, V1);
    const profile = profileWith(V1, versionsDir);

    const result = await installGeneration({
      profileDir: profile,
      version: V2,
      workbenchHome: root,
      runPnpm: async () => {
        throw new Error('pnpm 炸了');
      },
    });

    expect(result.ok).toBe(false);
    expect(result.message).toContain('pnpm 炸了');
  });

  it('★ adopt：把 per-version 清单换成指针 spec，并回读对齐', () => {
    const root = tempRoot();
    const versionsDir = join(root, 'versions');
    seedVersion(versionsDir, V1);
    const profile = profileWith(V1, versionsDir);

    const result = adoptGeneration({ profileDir: profile, version: V1, workbenchHome: root });

    expect(result.ok).toBe(true);
    expect(generationPointerTarget(profile)).toBe(join(versionsDir, V1));
    const deps = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')).dependencies as Record<string, string>;
    expect(deps['@dsh-workbench/core']).toBe(generationPointerSpec('@dsh-workbench/core'));
  });

  it('★ adopt：版本目录不全 → 不把 profile 指过去', () => {
    const root = tempRoot();
    const versionsDir = join(root, 'versions');
    seedVersion(versionsDir, V1);
    const profile = profileWith(V1, versionsDir);
    const manifest = readFileSync(join(profile, 'package.json'), 'utf8');

    const result = adoptGeneration({ profileDir: profile, version: V2, workbenchHome: root });

    expect(result.ok).toBe(false);
    expect(readFileSync(join(profile, 'package.json'), 'utf8')).toBe(manifest);
    expect(generationPointerTarget(profile)).toBeUndefined();
  });
});
