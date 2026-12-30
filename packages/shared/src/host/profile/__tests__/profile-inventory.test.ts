import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { profileManifestFrom, profileManifestOf, profileNamesOf } from '../profile-inventory.js';

const ROOT = mkdtempSync(join(tmpdir(), 'dsh-wb-profile-inventory-'));

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

function dirWith(manifest?: unknown): string {
  const dir = mkdtempSync(join(ROOT, 'dir-'));
  if (manifest !== undefined) {
    writeFileSync(
      join(dir, 'package.json'),
      typeof manifest === 'string' ? manifest : `${JSON.stringify(manifest)}\n`,
      'utf8',
    );
  }
  return dir;
}

describe('profile 清点：谁算一个 profile', () => {
  it('只收带 package.json 的目录与符号链接，按名字排', () => {
    const profilesDir = mkdtempSync(join(ROOT, 'profiles-'));
    mkdirSync(join(profilesDir, 'zeta'));
    writeFileSync(join(profilesDir, 'zeta', 'package.json'), '{}', 'utf8');
    mkdirSync(join(profilesDir, 'alpha'));
    writeFileSync(join(profilesDir, 'alpha', 'package.json'), '{}', 'utf8');
    mkdirSync(join(profilesDir, 'no-manifest'));
    writeFileSync(join(profilesDir, 'plain-file'), '{}', 'utf8');
    const real = dirWith({ name: 'linked' });
    symlinkSync(real, join(profilesDir, 'beta'));

    expect(profileNamesOf(profilesDir)).toEqual(['alpha', 'beta', 'zeta']);
  });

  it('读不了的目录按空处理', () => {
    expect(profileNamesOf(join(ROOT, '没有这个目录'))).toEqual([]);
  });
});

describe('profile 清单读法：只收窄出依赖与 bundle', () => {
  it('依赖只留字符串写法，bundle 只留字符串项，原文照给', () => {
    const dir = dirWith({
      name: 'p',
      scripts: { dev: 'keep' },
      dependencies: { '@t/a': '1.0.0', '@t/b': 'git+ssh://host/repo.git#sha' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 7, 'nope'] } },
    });
    const read = profileManifestOf(dir);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.manifest.dependencies).toEqual({
      '@t/a': '1.0.0',
      '@t/b': 'git+ssh://host/repo.git#sha',
    });
    expect(read.manifest.bundles).toEqual(['@deepseek-ai/dsh-base', 'nope']);
    expect(read.manifest.raw['scripts']).toEqual({ dev: 'keep' });
  });

  it('缺 dependencies 或 dsh 都按空收窄，不算坏清单', () => {
    const read = profileManifestOf(dirWith({ name: 'bare' }));
    expect(read).toEqual({ ok: true, manifest: { raw: { name: 'bare' }, dependencies: {}, bundles: [] } });
  });

  it('记录层直接读一份对象：非字符串依赖与非数组 bundles 都丢掉', () => {
    const raw = { dependencies: { '@t/a': '^1.0.0', '@t/b': 7 }, dsh: { profile: { bundles: '@not-array' } } };
    expect(profileManifestFrom(raw)).toEqual({
      raw,
      dependencies: { '@t/a': '^1.0.0' },
      bundles: [],
    });
  });

  it('读不动 / 不是 JSON / 不是对象都只有一个结论：读不出来', () => {
    expect(profileManifestOf(dirWith()).ok).toBe(false);
    expect(profileManifestOf(dirWith('{ 不是 JSON')).ok).toBe(false);
    expect(profileManifestOf(dirWith('[]'))).toEqual({ ok: false, problem: 'package.json 不是一份对象' });
    expect(profileManifestOf(join(ROOT, '没有这个目录')).ok).toBe(false);
  });
});