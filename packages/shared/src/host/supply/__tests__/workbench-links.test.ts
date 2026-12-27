import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generationPointerPath, generationPointerTarget } from '../release/generation-pointer.js';
import { generationAlignedProblems, reconcileWorkbenchLinks } from '../install/workbench-links.js';

const POINTER_SPEC = (pkg: string): string => `link:.dsh-workbench/current/node_modules/@dsh-workbench/${pkg}`;

const PKGS = ['core', 'shared'] as const;
const OBSOLETE = '@dsh-workbench/adapter-profile';

const roots: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-links-'));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writePackage(dir: string, version: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'x', version })}\n`);
}

interface Fixture {
  readonly root: string;
  readonly profile: string;
  readonly versions: Readonly<Record<'old' | 'new', string>>;
}

function fixture(options: { lock?: boolean; oldAsDir?: boolean } = {}): Fixture {
  const root = tempRoot();
  const profile = join(root, 'profiles', 'desktop');
  const old = join(root, 'workbench', 'versions', '1.3.0');
  const next = join(root, 'workbench', 'versions', '1.3.1');
  for (const pkg of PKGS) {
    writePackage(join(old, 'node_modules', '@dsh-workbench', pkg), '1.3.0');
    writePackage(join(next, 'node_modules', '@dsh-workbench', pkg), '1.3.1');
  }
  mkdirSync(join(profile, 'node_modules', '@dsh-workbench'), { recursive: true });
  const dependencies: Record<string, string> = {};
  for (const pkg of PKGS) {
    dependencies[`@dsh-workbench/${pkg}`] =
      `link:../../workbench/versions/1.3.0/node_modules/@dsh-workbench/${pkg}`;
    const link = join(profile, 'node_modules', '@dsh-workbench', pkg);
    if (options.oldAsDir === true) {
      writePackage(join(link, ''), '1.3.0');
    } else {
      symlinkSync(
        `../../../../workbench/versions/1.3.0/node_modules/@dsh-workbench/${pkg}`,
        link,
      );
    }
  }
  writeFileSync(
    join(profile, 'package.json'),
    `${JSON.stringify({ name: 'dsh-profile-desktop', dependencies }, undefined, 2)}\n`,
  );
  if (options.lock !== false) {
    const entries = PKGS.map(
      (pkg) =>
        `      '@dsh-workbench/${pkg}':\n` +
        `        specifier: link:../../../workbench/versions/1.3.0/node_modules/@dsh-workbench/${pkg}\n` +
        `        version: link:../../../workbench/versions/1.3.0/node_modules/@dsh-workbench/${pkg}`,
    ).join('\n');
    writeFileSync(
      join(profile, 'pnpm-lock.yaml'),
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n${entries}\n`,
    );
  }
  return { root, profile, versions: { old, new: next } };
}

function manifestSpecs(profile: string): Record<string, string> {
  return JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')).dependencies as Record<string, string>;
}

function addObsolete(profile: string, versions: { readonly old: string }): void {
  writePackage(join(versions.old, 'node_modules', '@dsh-workbench', 'adapter-profile'), '1.3.0');
  const manifestPath = join(profile, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
  manifest.dependencies[OBSOLETE] =
    'link:../../workbench/versions/1.3.0/node_modules/@dsh-workbench/adapter-profile';
  writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
  symlinkSync(
    '../../../../workbench/versions/1.3.0/node_modules/@dsh-workbench/adapter-profile',
    join(profile, 'node_modules', '@dsh-workbench', 'adapter-profile'),
  );
  const lockPath = join(profile, 'pnpm-lock.yaml');
  const entry =
    `      '${OBSOLETE}':\n` +
    `        specifier: link:../../../workbench/versions/1.3.0/node_modules/${OBSOLETE}\n` +
    `        version: link:../../../workbench/versions/1.3.0/node_modules/${OBSOLETE}\n`;
  writeFileSync(
    lockPath,
    readFileSync(lockPath, 'utf8').replace('    dependencies:\n', `    dependencies:\n${entry}`),
  );
}

describe('reconcileWorkbenchLinks（换版时把清单、锁、软链一起对齐）', () => {
  it('★ 清单 / 锁 / 软链都指向旧的一代 → 三处一起换成新的一代', () => {
    const { profile, versions } = fixture();

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.changed).toEqual(['@dsh-workbench/core', '@dsh-workbench/shared']);
    expect(result.unsupported).toEqual([]);
    const specs = manifestSpecs(profile);
    const lock = readFileSync(join(profile, 'pnpm-lock.yaml'), 'utf8');
    expect(generationPointerTarget(profile)).toBe(versions.new);
    for (const pkg of PKGS) {
      const wanted = `link:.dsh-workbench/current/node_modules/@dsh-workbench/${pkg}`;
      expect(specs[`@dsh-workbench/${pkg}`]).toBe(wanted);
      expect(lock).toContain(`specifier: ${wanted}`);
      expect(lock).toContain(`version: ${wanted}`);
      const link = join(profile, 'node_modules', '@dsh-workbench', pkg);
      expect(resolve(dirname(link), readlinkSync(link))).toBe(
        resolve(profile, `.dsh-workbench/current/node_modules/@dsh-workbench/${pkg}`),
      );
    }
  });

  it('★ 已经一致 → 什么都不改（幂等）', () => {
    const { profile, versions } = fixture();
    reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    const again = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(again.changed).toEqual([]);
    expect(again.unsupported).toEqual([]);
  });

  it('没有锁文件 → 只改清单和软链，不造一个锁出来', () => {
    const { profile, versions } = fixture({ lock: false });

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.changed).toEqual(['@dsh-workbench/core', '@dsh-workbench/shared']);
    expect(existsSync(join(profile, 'pnpm-lock.yaml'))).toBe(false);
    expect(manifestSpecs(profile)['@dsh-workbench/core']).toContain('.dsh-workbench/current/');
  });

  it('node_modules 里是真目录、不是软链 → 记进 unsupported，不动它', () => {
    const { profile, versions } = fixture({ oldAsDir: true });

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.unsupported).toEqual(['@dsh-workbench/core', '@dsh-workbench/shared']);
    expect(result.changed).toEqual([]);
    expect(manifestSpecs(profile)['@dsh-workbench/core']).toContain('versions/1.3.0/');
  });

  it('★ 清单里是 registry spec → 不是托管形态，一个字节都不动', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies['@dsh-workbench/core'] = '^1.3.0';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.changed).toEqual([]);
    expect(result.unsupported).toEqual(['@dsh-workbench/core']);
    expect(JSON.parse(readFileSync(manifestPath, 'utf8')).dependencies['@dsh-workbench/core']).toBe('^1.3.0');
    expect(generationPointerTarget(profile)).toBeUndefined();
  });

  it('★ 清单里有、锁里没有的那一条 → 补进锁；三处回读同代', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies['@dsh-workbench/module-tools'] =
      'link:../../workbench/versions/1.3.0/node_modules/@dsh-workbench/module-tools';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    writePackage(join(versions.new, 'node_modules', '@dsh-workbench', 'module-tools'), '1.3.1');
    writePackage(join(versions.old, 'node_modules', '@dsh-workbench', 'module-tools'), '1.3.0');
    symlinkSync('../../../../workbench/versions/1.3.0/node_modules/@dsh-workbench/module-tools', join(profile, 'node_modules', '@dsh-workbench', 'module-tools'));

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.changed).toContain('@dsh-workbench/module-tools');
    const lock = readFileSync(join(profile, 'pnpm-lock.yaml'), 'utf8');
    expect(lock).toContain(`'@dsh-workbench/module-tools':`);
    expect(lock).toContain(`specifier: ${POINTER_SPEC('module-tools')}`);
    expect(
      generationAlignedProblems({
        profileDir: profile,
        versionDir: versions.new,
        packages: ['@dsh-workbench/core', '@dsh-workbench/module-tools'],
      }),
    ).toEqual([]);
  });

  it('★ 锁写到一半抛错 → 抛错，清单与指针退回原样', () => {
    const { profile, versions } = fixture();
    const manifest = readFileSync(join(profile, 'package.json'), 'utf8');

    expect(() =>
      reconcileWorkbenchLinks({
        profileDir: profile,
        versionDir: versions.new,
        write: (file, text) => {
          if (file.endsWith('pnpm-lock.yaml')) throw new Error('EACCES: 锁写不下去');
          writeFileSync(file, text);
        },
      }),
    ).toThrow(/EACCES/u);
    expect(readFileSync(join(profile, 'package.json'), 'utf8')).toBe(manifest);
    expect(generationPointerTarget(profile)).toBeUndefined();
    for (const pkg of PKGS) {
      const link = join(profile, 'node_modules', '@dsh-workbench', pkg);
      expect(resolve(dirname(link), readlinkSync(link))).toBe(
        resolve(versions.old, 'node_modules', '@dsh-workbench', pkg),
      );
    }
  });

  it('★ CRLF 的锁照样改（行尾差异不影响判定）', () => {
    const { profile, versions } = fixture();
    const lockPath = join(profile, 'pnpm-lock.yaml');
    writeFileSync(lockPath, readFileSync(lockPath, 'utf8').split('\n').join('\r\n'));

    reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    const after = readFileSync(lockPath, 'utf8');
    expect(after).toContain('specifier: link:.dsh-workbench/current/node_modules/');
    expect(after).toContain('version: link:.dsh-workbench/current/node_modules/');
  });

  it('★ 两份锁（含 node_modules/.pnpm/lock.yaml）都改', () => {
    const { profile, versions } = fixture();
    mkdirSync(join(profile, 'node_modules', '.pnpm'), { recursive: true });
    writeFileSync(join(profile, 'node_modules', '.pnpm', 'lock.yaml'), readFileSync(join(profile, 'pnpm-lock.yaml'), 'utf8'));

    reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    const declared = readFileSync(join(profile, 'pnpm-lock.yaml'), 'utf8');
    const virtual = readFileSync(join(profile, 'node_modules', '.pnpm', 'lock.yaml'), 'utf8');
    expect(virtual).toBe(declared);
    expect(declared).toContain('.dsh-workbench/current/node_modules/');
  });

  it('★ 回读不一致（锁里缺 specifier）→ 抛错并回滚，三处同代才算成功', () => {
    const { profile, versions } = fixture();
    const lockPath = join(profile, 'pnpm-lock.yaml');
    const broken = readFileSync(lockPath, 'utf8')
      .split('\n')
      .filter((line) => !line.includes('specifier: link:'))
      .join('\n');
    writeFileSync(lockPath, broken);
    const manifest = readFileSync(join(profile, 'package.json'), 'utf8');

    expect(() => reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new })).toThrow(/对齐没完成/u);
    expect(readFileSync(join(profile, 'package.json'), 'utf8')).toBe(manifest);
    expect(readFileSync(lockPath, 'utf8')).toBe(broken);
    expect(generationPointerTarget(profile)).toBeUndefined();
  });

  it('★ 锁格式不认识（v6）→ 抛错，清单、锁、指针一起退回原样', () => {
    const { profile, versions } = fixture();
    const lockPath = join(profile, 'pnpm-lock.yaml');
    const before = readFileSync(lockPath, 'utf8').replace("lockfileVersion: '9.0'", "lockfileVersion: '6.0'");
    writeFileSync(lockPath, before);

    expect(() => reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new })).toThrow(/lockfileVersion/u);
    expect(manifestSpecs(profile)['@dsh-workbench/core']).toContain('versions/1.3.0/');
    expect(generationPointerTarget(profile)).toBeUndefined();
    expect(readFileSync(lockPath, 'utf8')).toBe(before);
  });

  it.skipIf(process.platform === 'win32')('★ POSIX 上指针与 node_modules 链接都写相对目标（DSH_HOME 可搬）', () => {
    const { profile, versions } = fixture();

    reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(readlinkSync(generationPointerPath(profile)).startsWith('/')).toBe(false);
    for (const pkg of PKGS) {
      expect(readlinkSync(join(profile, 'node_modules', '@dsh-workbench', pkg)).startsWith('/')).toBe(false);
    }
  });

  it('清单声明了托管链接、版本目录里却没有这个包 → 不动，记 unsupported', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies['@dsh-workbench/module-tools'] =
      'link:../../workbench/versions/1.3.0/node_modules/@dsh-workbench/module-tools';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    const before = readFileSync(manifestPath, 'utf8');

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.changed).toEqual([]);
    expect(result.unsupported).toEqual(['@dsh-workbench/module-tools']);
    expect(readFileSync(manifestPath, 'utf8')).toBe(before);
    expect(generationPointerTarget(profile)).toBeUndefined();
  });

  it('要切换过去的那一代里没有这族包 → 一个字节都不动', () => {
    const { root, profile } = fixture();

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: join(root, 'workbench', 'versions', '9.9.9') });

    expect(result.changed).toEqual([]);
    expect(result.unsupported).toEqual([]);
    expect(manifestSpecs(profile)['@dsh-workbench/core']).toContain('versions/1.3.0/');
  });

  it('★ 带安装集对齐时，清掉不在新集合里的托管旧条目（清单 / 锁 / 链接）', () => {
    const { profile, versions } = fixture();
    addObsolete(profile, versions);
    const packages = ['@dsh-workbench/core', '@dsh-workbench/shared'];

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new, packages });

    expect(result.unsupported).toEqual([]);
    expect(result.changed).toContain(OBSOLETE);
    expect(manifestSpecs(profile)).not.toHaveProperty(OBSOLETE);
    expect(readFileSync(join(profile, 'pnpm-lock.yaml'), 'utf8')).not.toContain(OBSOLETE);
    expect(lstatSync(join(profile, 'node_modules', '@dsh-workbench', 'adapter-profile'), { throwIfNoEntry: false })).toBeUndefined();
    expect(generationAlignedProblems({ profileDir: profile, versionDir: versions.new, packages })).toEqual([]);
  });

  it('★ 移出集合又写成非托管 spec → 拒绝切换并点名，不猜测用户意图', () => {
    const { profile, versions } = fixture();
    addObsolete(profile, versions);
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies[OBSOLETE] = '^1.3.0';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);

    const result = reconcileWorkbenchLinks({
      profileDir: profile,
      versionDir: versions.new,
      packages: ['@dsh-workbench/core', '@dsh-workbench/shared'],
    });

    expect(result.changed).toEqual([]);
    expect(result.unsupported).toEqual([OBSOLETE]);
    expect(manifestSpecs(profile)[OBSOLETE]).toBe('^1.3.0');
  });

  it('★ 用户自己的工作台外依赖原样保留，不记 unsupported', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies['left-pad'] = '^1.3.0';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    const packages = ['@dsh-workbench/core', '@dsh-workbench/shared'];

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new, packages });

    expect(result.unsupported).toEqual([]);
    expect(manifestSpecs(profile)['left-pad']).toBe('^1.3.0');
  });

  it('★ 不属于工作台发布族的 @dsh-workbench/* 模块依赖原样保留', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies['@dsh-workbench/module-hello'] = 'link:/hello';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    const packages = ['@dsh-workbench/core', '@dsh-workbench/shared'];

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new, packages });

    expect(result.unsupported).toEqual([]);
    expect(manifestSpecs(profile)['@dsh-workbench/module-hello']).toBe('link:/hello');
  });

  it('★ 移出集合但 node_modules 里是真目录 → 不删，记 unsupported', () => {
    const { profile, versions } = fixture();
    addObsolete(profile, versions);
    const link = join(profile, 'node_modules', '@dsh-workbench', 'adapter-profile');
    rmSync(link, { recursive: true, force: true });
    writePackage(link, '1.3.0');

    const result = reconcileWorkbenchLinks({
      profileDir: profile,
      versionDir: versions.new,
      packages: ['@dsh-workbench/core', '@dsh-workbench/shared'],
    });

    expect(result.changed).toEqual([]);
    expect(result.unsupported).toEqual([OBSOLETE]);
    expect(manifestSpecs(profile)[OBSOLETE]).toContain('versions/1.3.0/');
  });

  it('★ 带安装集对齐时，清单里缺的托管条目会被补上，四处同代', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    delete manifest.dependencies['@dsh-workbench/shared'];
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    const packages = ['@dsh-workbench/core', '@dsh-workbench/shared'];

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new, packages });

    expect(result.unsupported).toEqual([]);
    expect(result.changed).toContain('@dsh-workbench/shared');
    expect(manifestSpecs(profile)['@dsh-workbench/shared']).toBe(
      'link:.dsh-workbench/current/node_modules/@dsh-workbench/shared',
    );
    expect(generationAlignedProblems({ profileDir: profile, versionDir: versions.new, packages })).toEqual([]);
  });

  it('★ 带安装集对齐时，清单里缺且版本目录里也没有的条目报 unsupported，不补声明', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    delete manifest.dependencies['@dsh-workbench/shared'];
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    const before = readFileSync(manifestPath, 'utf8');
    const packages = ['@dsh-workbench/core', '@dsh-workbench/shared', '@dsh-workbench/absent'];

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new, packages });

    expect(result.changed).toEqual([]);
    expect(result.unsupported).toEqual(['@dsh-workbench/absent']);
    expect(readFileSync(manifestPath, 'utf8')).toBe(before);
  });

  it('★ 带安装集对齐时，可更新的 registry spec 会被接过来改成指针', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    manifest.dependencies['@dsh-workbench/core'] = '^1.3.0';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
    const packages = ['@dsh-workbench/core', '@dsh-workbench/shared'];

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new, packages });

    expect(result.unsupported).toEqual([]);
    expect(result.changed).toContain('@dsh-workbench/core');
    expect(manifestSpecs(profile)['@dsh-workbench/core']).toBe(
      'link:.dsh-workbench/current/node_modules/@dsh-workbench/core',
    );
    expect(generationAlignedProblems({ profileDir: profile, versionDir: versions.new, packages })).toEqual([]);
  });

  it('不带安装集对齐时，清单里缺的托管条目不补，也不报 unsupported', () => {
    const { profile, versions } = fixture();
    const manifestPath = join(profile, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
    delete manifest.dependencies['@dsh-workbench/shared'];
    writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);

    const result = reconcileWorkbenchLinks({ profileDir: profile, versionDir: versions.new });

    expect(result.unsupported).toEqual([]);
    expect(result.changed).toEqual(['@dsh-workbench/core']);
    expect(manifestSpecs(profile)).not.toHaveProperty('@dsh-workbench/shared');
  });
});
