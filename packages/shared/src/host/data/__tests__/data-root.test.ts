import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  artifactDir,
  artifactsRoot,
  binDir,
  browserStateFile,
  diagnosticsRecords,
  diagnosticsRuns,
  dshHome,
  dshHomeOf,
  marketIndexBase,
  marketSourceDir,
  dshProfileDirOf,
  profilesRootOf,
  releaseLock,
  releasesFile,
  runtimeRootOf,
  seedLog,
  versionsDir,
  workbenchProfileOf,
  workbenchRoot,
  workbenchRootOf,
  workshopDir,
  workspacesRoot,
} from '../data-root.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('dshHome', () => {
  it('★ DSH_HOME 优先', () => {
    vi.stubEnv('DSH_HOME', '/tmp/explicit-home');

    expect(dshHome()).toBe('/tmp/explicit-home');
  });

  it('★ 没配 DSH_HOME 时交给系统的用户主目录，不自己拼 HOME', () => {
    vi.stubEnv('DSH_HOME', '');
    vi.stubEnv('HOME', '');

    expect(dshHome()).toBe(join(homedir(), '.dsh'));
    expect(dshHome()).not.toBe('/.dsh');
  });

  it('★ 无论 HOME 怎么写，数据根都跟着系统的用户主目录走', () => {
    vi.stubEnv('DSH_HOME', '');
    vi.stubEnv('HOME', '/tmp/posix-only-home');

    expect(dshHome()).toBe(join(homedir(), '.dsh'));
  });

  it('★ workbenchRoot 与 workspacesRoot 都挂在数据根下面', () => {
    vi.stubEnv('DSH_HOME', '/tmp/root');
    vi.stubEnv('DSH_WORKBENCH_HOME', '');

    expect(workbenchRoot()).toBe(join('/tmp/root', 'workbench'));
    expect(workspacesRoot()).toBe(join('/tmp/root', 'workbench', 'workspaces'));
  });

  it('DSH_WORKBENCH_HOME 能单独指定运行时根', () => {
    vi.stubEnv('DSH_HOME', '/tmp/root');
    vi.stubEnv('DSH_WORKBENCH_HOME', '/tmp/runtime');

    expect(workbenchRoot()).toBe('/tmp/runtime');
    expect(workspacesRoot()).toBe(join('/tmp/runtime', 'workspaces'));
  });

  it('没配 DSH_WORKBENCH_HOME 时，工作台根按 WORKBENCH_PROFILE 取名（默认 workbench）', () => {
    vi.stubEnv('DSH_HOME', '/tmp/root');
    vi.stubEnv('DSH_WORKBENCH_HOME', '');
    vi.stubEnv('WORKBENCH_PROFILE', 'wb2');

    expect(workbenchProfileOf()).toBe('wb2');
    expect(workbenchRoot()).toBe(join('/tmp/root', 'wb2'));
    expect(profilesRootOf()).toBe(join('/tmp/root', 'profiles'));
    expect(dshProfileDirOf('wb2')).toBe(join('/tmp/root', 'profiles', 'wb2'));
  });

  it('profile 与工作台根的环境口径都在 owner 里归零（trim / 空串 / 显式入参）', () => {
    expect(workbenchProfileOf({ WORKBENCH_PROFILE: '  ' })).toBe('workbench');
    expect(workbenchProfileOf({ WORKBENCH_PROFILE: ' wb3 ' })).toBe('wb3');
    expect(workbenchRootOf('/tmp/g', { DSH_HOME: '/tmp/env', WORKBENCH_PROFILE: 'wb2' })).toBe(join('/tmp/g', 'wb2'));
    expect(workbenchRootOf('/tmp/g', { WORKBENCH_PROFILE: 'wb2', DSH_WORKBENCH_HOME: '/tmp/runtime' })).toBe('/tmp/runtime');
    expect(dshProfileDirOf('web', '/tmp/g', { DSH_HOME: '/tmp/env' })).toBe(join('/tmp/g', 'profiles', 'web'));
    expect(profilesRootOf('', { DSH_HOME: '/tmp/env' })).toBe(join('/tmp/env', 'profiles'));
  });

  it('显式 home 覆盖环境变量，空串仍回退系统主目录', () => {
    expect(dshHomeOf('/tmp/given', { DSH_HOME: '/tmp/env' })).toBe('/tmp/given');
    expect(dshHomeOf('', { DSH_HOME: '' })).toBe(join(homedir(), '.dsh'));
    expect(workbenchRootOf('/tmp/given', { DSH_HOME: '/tmp/env' })).toBe(join('/tmp/given', 'workbench'));
    expect(workbenchRootOf('/tmp/given', { DSH_WORKBENCH_HOME: '/tmp/runtime' })).toBe('/tmp/runtime');
  });
});

describe('数据根目录表', () => {
  it('根下各条目都由具名访问器给路径', () => {
    const root = '/tmp/wb';
    expect(diagnosticsRuns(root)).toBe(join(root, 'diagnostics', 'runs'));
    expect(diagnosticsRecords(root)).toBe(join(root, 'diagnostics', 'records'));
    expect(artifactsRoot(root)).toBe(join(root, 'artifacts'));
    expect(artifactDir('pkg-1234', root)).toBe(join(root, 'artifacts', 'pkg-1234'));
    expect(releasesFile('unit', root)).toBe(join(root, 'releases', 'unit.json'));
    expect(releaseLock('key', root)).toBe(join(root, 'locks', 'key.lock'));
    expect(workshopDir(root)).toBe(join(root, 'diy'));
    expect(seedLog(root)).toBe(join(root, 'seed.log'));
    expect(binDir(root)).toBe(join(root, 'bin'));
    expect(versionsDir(root)).toBe(join(root, 'versions'));
    expect(marketIndexBase(root)).toBe(join(root, 'market-index'));
    expect(marketSourceDir('source', root)).toBe(join(root, 'market-index', 'source'));
    expect(browserStateFile(root)).toBe(join(root, 'browser.json'));
    expect(runtimeRootOf('runtime', root)).toBe(join(root, 'runtime'));
  });
});
