import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { unmanagedUpdateLinks, versionLinksOf } from '../version-dir.js';

const PACKAGES = ['@dsh-workbench/core'] as const;

let dirs: string[] = [];

function profileWith(spec: string): { profileDir: string; versionsDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'wb-version-links-'));
  dirs.push(root);
  const profileDir = join(root, 'profiles', 'desktop');
  const versionsDir = join(root, 'workbench', 'versions');
  mkdirSync(join(versionsDir, '1.2.0', 'node_modules', PACKAGES[0]), { recursive: true });
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(
    join(profileDir, 'package.json'),
    `${JSON.stringify({ name: 'dsh-profile-desktop', private: true, dependencies: { [PACKAGES[0]]: spec } }, null, 2)}\n`,
  );
  return { profileDir, versionsDir };
}

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe('升级前判定哪些 spec 不是托管形态', () => {
  const allowed = [
    '^1.6.3',
    '1.6.3',
    'latest',
    'next',
    '*',
    '>=1.6.3 <2',
    'v1.6.3 - v1.8.0',
    'npm:@dsh-workbench/core@^1.6.3',
    'npm:@scope/pkg',
    'link:../../workbench/versions/1.2.0/node_modules/@dsh-workbench/core',
  ];
  const refused = [
    'github:someone/dsh-workbench#v1.2.3',
    'someone/dsh-workbench#v1.2.3',
    'git+https://example.com/repo.git',
    'git@github.com:someone/dsh-workbench.git',
    'git@host:repo.git',
    'git@internal.gitlab:workbench.git',
    '..',
    'workbench.tgz',
    'git+ssh://git@example.com/repo.git',
    'https://example.com/workbench.tgz',
    'file:../local',
    'link:../repo/packages/core',
    'workspace:*',
    'catalog:default',
    'npm:workbench@file:../local',
    'npm:file:../local',
    'npm:workbench@git+https://example.com/repo.git',
  ];

  it.each(allowed)('放行 registry 范围 %s', (spec) => {
    const { profileDir, versionsDir } = profileWith(spec);
    const links = versionLinksOf({ profileDir, versionDir: join(versionsDir, '1.2.0'), packages: PACKAGES });
    expect(unmanagedUpdateLinks({ profileDir, versionsDir, links })).toEqual([]);
  });

  it.each(refused)('拦下非托管 spec %s', (spec) => {
    const { profileDir, versionsDir } = profileWith(spec);
    const links = versionLinksOf({ profileDir, versionDir: join(versionsDir, '1.2.0'), packages: PACKAGES });
    expect(unmanagedUpdateLinks({ profileDir, versionsDir, links })).toEqual([...PACKAGES]);
  });

  it('★ 清单坏了直接抛，不假装没有非托管链接', () => {
    const { profileDir, versionsDir } = profileWith('link:.dsh-workbench/current/node_modules/@dsh-workbench/core');
    writeFileSync(join(profileDir, 'package.json'), '{bad', 'utf8');
    const links = versionLinksOf({ profileDir, versionDir: join(versionsDir, '1.2.0'), packages: PACKAGES });
    expect(() => unmanagedUpdateLinks({ profileDir, versionsDir, links })).toThrow('读不了 profile 的 package.json');
  });

  it('已经是指针 spec 时放行', () => {
    const { profileDir, versionsDir } = profileWith('link:.dsh-workbench/current/node_modules/@dsh-workbench/core');
    const links = versionLinksOf({ profileDir, versionDir: join(versionsDir, '1.2.0'), packages: PACKAGES });
    expect(unmanagedUpdateLinks({ profileDir, versionsDir, links })).toEqual([]);
  });
});
