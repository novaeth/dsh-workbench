import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { seedWorkshop, workshopPathsOf, workshopSeedPlanOf } from '../workshop-generation.js';
import type { WorkshopDetachContext, WorkshopInstallContext, WorkshopPaths } from '../workshop-generation.js';
import { acquireLock } from '../workshop-lock.js';
import type { RootEnv } from '../../data/data-root.js';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      chmodSync(root, 0o755);
    } catch {
      rmSync(root, { recursive: true, force: true });
      continue;
    }
    rmSync(root, { recursive: true, force: true });
  }
});

function makeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-workshop-')));
  roots.push(root);
  return root;
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writePackage(dir: string, version: string, extra: Record<string, unknown> = {}): void {
  writeJson(join(dir, 'package.json'), { name: 'pkg', version, ...extra });
}

function workspaceOf(root: string, custom?: string): { env: RootEnv; paths: WorkshopPaths } {
  const env: RootEnv =
    custom === undefined ? { DSH_HOME: root, DSH_WORKBENCH_HOME: '' } : { DSH_HOME: root, DSH_WORKBENCH_HOME: custom };
  return { env, paths: workshopPathsOf(env) };
}

function shellRootOf(root: string, version: string, primitives?: string): string {
  const shell = join(root, 'shell');
  writePackage(
    shell,
    version,
    primitives === undefined
      ? {}
      : { devDependencies: { '@deepseek-ai/dsh-client-ui-primitives': primitives } },
  );
  return shell;
}

function packageRootOf(root: string, version = '0.2.0', primitives?: string): string {
  const dir = join(root, 'core');
  writePackage(
    dir,
    version,
    primitives === undefined
      ? {}
      : { devDependencies: { '@deepseek-ai/dsh-client-ui-primitives': primitives } },
  );
  return dir;
}

function writeInstalled(paths: WorkshopPaths, version: string): void {
  for (const name of ['core', 'module-tools', 'shared']) {
    writeJson(join(paths.diy, 'node_modules', '@dsh-workbench', name, 'package.json'), { name, version });
  }
}

function seedManifest(paths: WorkshopPaths, installed?: string): void {
  writeJson(paths.manifest, { name: 'dsh-workbench-diy', version: '0.0.0', private: true });
  if (installed !== undefined) writeInstalled(paths, installed);
}

function detachRecorder(): { detachSync: (context: WorkshopDetachContext) => void; calls: WorkshopDetachContext[] } {
  const calls: WorkshopDetachContext[] = [];
  return { calls, detachSync: (context) => { calls.push(context); } };
}

function installWith(
  paths: WorkshopPaths,
  target: string,
  code = 0,
  sideEffect?: (context: WorkshopInstallContext) => void,
): { install: (context: WorkshopInstallContext) => number; calls: WorkshopInstallContext[] } {
  const calls: WorkshopInstallContext[] = [];
  return {
    calls,
    install: (context) => {
      calls.push(context);
      sideEffect?.(context);
      writeInstalled(paths, target);
      return code;
    },
  };
}

function writeStateAt(paths: WorkshopPaths, at: string, version = '9.9.9'): void {
  writeJson(paths.syncState, { state: 'failed', version, at });
}

describe('workshopPathsOf', () => {
  it('★ 路径跟随 DSH_WORKBENCH_HOME，再回退 DSH_HOME/workbench', () => {
    const base = makeRoot();
    const paths = workshopPathsOf({ DSH_HOME: base, DSH_WORKBENCH_HOME: '' });
    expect(paths.workbenchHome).toBe(join(base, 'workbench'));
    expect(paths.diy).toBe(join(base, 'workbench', 'diy'));
    expect(paths.manifest).toBe(join(base, 'workbench', 'diy', 'package.json'));
    expect(paths.syncState).toBe(join(base, 'workbench', 'diy', '.sync.json'));
    expect(paths.syncLock).toBe(join(base, 'workbench', 'diy', '.sync.lock'));
    expect(paths.seedLog).toBe(join(base, 'workbench', 'seed.log'));
    expect(paths.entryDir).toBe(join(base, 'workbench', 'bin'));
    expect(paths.entryFile).toBe(join(base, 'workbench', 'bin', 'dsh-wb-module'));
    expect(paths.packages).toBe(join(base, 'workbench', 'diy', 'packages'));
    const custom = join(base, 'runtime');
    const customPaths = workshopPathsOf({ DSH_HOME: base, DSH_WORKBENCH_HOME: custom });
    expect(customPaths.workbenchHome).toBe(custom);
    expect(customPaths.diy).toBe(join(custom, 'diy'));
  });
});

describe('seedWorkshop 骨架与 full', () => {
  it('★ full 无基准按副本版本建骨架（含 AGENTS.md）并装依赖', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root, '0.2.0', '0.0.5');
    const installer = installWith(paths, '0.2.0');
    const detach = detachRecorder();
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: '',
      env,
      install: installer.install,
      detachSync: detach.detachSync,
      log: (line) => logs.push(line),
    });
    expect(result).toEqual({ exitCode: 0, action: 'skeleton' });
    const manifest = JSON.parse(readFileSync(paths.manifest, 'utf8'));
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe('^0.2.0');
    expect(manifest.devDependencies['@dsh-workbench/module-tools']).toBe('^0.2.0');
    expect(manifest.devDependencies['@dsh-workbench/shared']).toBe('^0.2.0');
    expect(manifest.devDependencies['@deepseek-ai/dsh-client-ui-primitives']).toBe('0.0.5');
    expect(manifest.packageManager).toBe('pnpm@10.32.1');
    expect(manifest.pnpm).toBeUndefined();
    expect(readFileSync(join(paths.diy, 'pnpm-workspace.yaml'), 'utf8')).toContain('onlyBuiltDependencies:');
    expect(readFileSync(join(paths.diy, '.npmrc'), 'utf8')).toContain(`store-dir=${paths.diy.replaceAll('\\', '/')}/.pnpm-store`);
    expect(readFileSync(join(paths.diy, 'README.md'), 'utf8')).toContain('# DIY 工坊');
    expect(readFileSync(join(paths.diy, 'AGENTS.md'), 'utf8')).toContain('# DIY 工坊 · agent 说明');
    expect(existsSync(paths.packages)).toBe(true);
    expect(existsSync(paths.syncState)).toBe(false);
    expect(installer.calls).toHaveLength(1);
    expect(installer.calls[0]?.diy).toBe(paths.diy);
    expect(installer.calls[0]?.logFile).toBe(paths.seedLog);
    expect(detach.calls).toHaveLength(0);
  });

  it('★ full 已存在骨架不覆盖，依赖在就跳过安装', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root);
    const installer = installWith(paths, '0.2.0');
    const detach = detachRecorder();
    await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: '',
      env,
      install: installer.install,
      detachSync: detach.detachSync,
    });
    writeFileSync(join(paths.diy, 'README.md'), 'keep me\n', 'utf8');
    let callsAfter = 0;
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: '',
      env,
      install: () => {
        callsAfter += 1;
        return 0;
      },
      detachSync: detach.detachSync,
      log: (line) => logs.push(line),
    });
    expect(result.action).toBe('skeleton');
    expect(callsAfter).toBe(0);
    expect(readFileSync(join(paths.diy, 'README.md'), 'utf8')).toBe('keep me\n');
    expect(logs.some((line) => line.includes('跳过建骨架'))).toBe(true);
    expect(logs.some((line) => line.includes('工坊依赖已装，跳过'))).toBe(true);
  });

  it('★ full 安装依赖非零退出 → failed / 1', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root);
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: '',
      env,
      install: () => 1,
      detachSync: () => {},
      log: (line) => logs.push(line),
    });
    expect(result).toEqual({ exitCode: 1, action: 'failed' });
    expect(existsSync(paths.manifest)).toBe(true);
    expect(logs.some((line) => line.includes('装工坊依赖失败'))).toBe(true);
  });

  it('★ full 安装依赖抛错 → failed / 1 并写明原因', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root);
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: '',
      env,
      install: () => {
        throw new Error('假的 pnpm 挂了');
      },
      detachSync: () => {},
      log: (line) => logs.push(line),
    });
    expect(result).toEqual({ exitCode: 1, action: 'failed' });
    expect(existsSync(paths.manifest)).toBe(true);
    expect(logs.some((line) => line.includes('假的 pnpm 挂了'))).toBe(true);
  });

  it('★ 仓库副本用 link 规格并读仓库 packageManager，devDependencies 与 overrides 同值', async () => {
    const root = makeRoot();
    const repo = join(root, 'repo');
    writeJson(join(repo, 'package.json'), { name: 'repo', packageManager: 'pnpm@9.9.9' });
    const packageRoot = join(repo, 'packages', 'core');
    writePackage(packageRoot, '0.2.0');
    writePackage(join(repo, 'packages', 'module-tools'), '0.2.0');
    writePackage(join(repo, 'packages', 'shared'), '0.2.0');
    const { env, paths } = workspaceOf(root);
    const installer = installWith(paths, '0.2.0');
    await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: '',
      env,
      install: installer.install,
      detachSync: () => {},
    });
    const manifest = JSON.parse(readFileSync(paths.manifest, 'utf8'));
    const coreLink = `link:${join(repo, 'packages', 'core')}`;
    const toolsLink = `link:${join(repo, 'packages', 'module-tools')}`;
    const sharedLink = `link:${join(repo, 'packages', 'shared')}`;
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe(coreLink);
    expect(manifest.devDependencies['@dsh-workbench/module-tools']).toBe(toolsLink);
    expect(manifest.devDependencies['@dsh-workbench/shared']).toBe(sharedLink);
    expect(manifest.pnpm.overrides['@dsh-workbench/core']).toBe(coreLink);
    expect(manifest.pnpm.overrides['@dsh-workbench/module-tools']).toBe(toolsLink);
    expect(manifest.pnpm.overrides['@dsh-workbench/shared']).toBe(sharedLink);
    expect(manifest.packageManager).toBe('pnpm@9.9.9');
    expect(readFileSync(join(paths.diy, 'AGENTS.md'), 'utf8')).toContain('## 依赖');
  });

  it('★ full 带基准且依赖缺失时走同一同步复核并写 ok', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root);
    const shell = shellRootOf(root, '9.9.9', '1.2.3');
    const installer = installWith(paths, '9.9.9');
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: shell,
      env,
      install: installer.install,
      detachSync: () => {},
    });
    expect(result).toEqual({ exitCode: 0, action: 'synced', version: '9.9.9' });
    const manifest = JSON.parse(readFileSync(paths.manifest, 'utf8'));
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe('^9.9.9');
    expect(manifest.devDependencies['@deepseek-ai/dsh-client-ui-primitives']).toBe('1.2.3');
    expect(manifest.pnpm.overrides['@dsh-workbench/core']).toBe('^9.9.9');
    expect(manifest.pnpm.overrides['@deepseek-ai/dsh-client-ui-primitives']).toBeUndefined();
    expect(installer.calls).toHaveLength(1);
    expect(JSON.parse(readFileSync(paths.syncState, 'utf8'))).toMatchObject({ state: 'ok', version: '9.9.9' });
  });

  it('★ full 带基准且依赖已在但不同代时只拉起后台 sync', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root);
    const shell = shellRootOf(root, '9.9.9');
    seedManifest(paths, '0.0.1');
    const detach = detachRecorder();
    let installed = 0;
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: shell,
      env,
      install: () => {
        installed += 1;
        return 0;
      },
      detachSync: detach.detachSync,
    });
    expect(result.action).toBe('detached');
    expect(installed).toBe(0);
    expect(detach.calls).toHaveLength(1);
    expect(detach.calls[0]?.version).toBe('9.9.9');
    expect(existsSync(paths.syncState)).toBe(false);
  });
});

describe('seedWorkshop entry', () => {
  it('★ 无基准 / 同代 / 实装读不到都不动，不同代才拉起后台 sync', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9');
    const packageRoot = packageRootOf(root);
    const detach = detachRecorder();
    const logs: string[] = [];
    const base = {
      mode: 'entry' as const,
      packageRoot,
      env,
      install: () => 0,
      detachSync: detach.detachSync,
      log: (line: string) => logs.push(line),
    };
    expect((await seedWorkshop({ ...base, shellRoot: '' })).action).toBe('noop');
    expect(detach.calls).toHaveLength(0);
    seedManifest(paths, '9.9.9');
    expect((await seedWorkshop({ ...base, shellRoot: shell })).action).toBe('noop');
    expect(detach.calls).toHaveLength(0);
    writeInstalled(paths, '0.0.1');
    rmSync(join(paths.diy, 'node_modules', '@dsh-workbench', 'shared'), { recursive: true, force: true });
    expect((await seedWorkshop({ ...base, shellRoot: shell })).action).toBe('noop');
    expect(detach.calls).toHaveLength(0);
    writeInstalled(paths, '0.0.1');
    const result = await seedWorkshop({ ...base, shellRoot: shell });
    expect(result.action).toBe('detached');
    expect(detach.calls).toHaveLength(1);
    expect(detach.calls[0]).toEqual({
      shellRoot: shell,
      version: '9.9.9',
      env: { DSH_HOME: paths.dshHome, DSH_WORKBENCH_HOME: paths.workbenchHome, DSH_WB_SHELL_ROOT: shell },
      logFile: paths.seedLog,
    });
    expect(logs.some((line) => line.includes('后台自愈'))).toBe(true);
    expect(existsSync(paths.syncState)).toBe(false);
  });

  it('★ 同版本失败且一小时窗口内不拉起后台 sync、不改状态文件', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9');
    const packageRoot = packageRootOf(root);
    seedManifest(paths, '0.0.1');
    const now = Date.now();
    writeStateAt(paths, new Date(now - 60 * 1000).toISOString());
    const before = readFileSync(paths.syncState, 'utf8');
    const detach = detachRecorder();
    const result = await seedWorkshop({
      mode: 'entry',
      packageRoot,
      shellRoot: shell,
      env,
      install: () => 0,
      detachSync: detach.detachSync,
      now: () => now,
    });
    expect(result.action).toBe('noop');
    expect(detach.calls).toHaveLength(0);
    expect(readFileSync(paths.syncState, 'utf8')).toBe(before);
    const later = now + 3600 * 1000 + 1;
    const laterResult = await seedWorkshop({
      mode: 'entry',
      packageRoot,
      shellRoot: shell,
      env,
      install: () => 0,
      detachSync: detach.detachSync,
      now: () => later,
    });
    expect(laterResult.action).toBe('detached');
    expect(detach.calls).toHaveLength(1);
  });

  it('★ entry 尊重自定义 DSH_WORKBENCH_HOME 并把根传给后台 sync', async () => {
    const root = makeRoot();
    const custom = join(root, 'custom-workbench');
    const { env, paths } = workspaceOf(root, custom);
    const shell = shellRootOf(root, '9.9.9');
    const packageRoot = packageRootOf(root);
    seedManifest(paths, '0.0.1');
    const detach = detachRecorder();
    const result = await seedWorkshop({
      mode: 'entry',
      packageRoot,
      shellRoot: shell,
      env,
      install: () => 0,
      detachSync: detach.detachSync,
    });
    expect(result.action).toBe('detached');
    expect(paths.diy).toBe(join(custom, 'diy'));
    expect(detach.calls[0]?.env['DSH_WORKBENCH_HOME']).toBe(custom);
    expect(detach.calls[0]?.logFile).toBe(join(custom, 'seed.log'));
  });
});

describe('seedWorkshop sync 锁与协议', () => {
  function setup(installed = '0.0.1'): {
    root: string;
    env: RootEnv;
    paths: WorkshopPaths;
    shell: string;
    packageRoot: string;
    installer: ReturnType<typeof installWith>;
  } {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9');
    const packageRoot = packageRootOf(root);
    seedManifest(paths, installed);
    return { root, env, paths, shell, packageRoot, installer: installWith(paths, '9.9.9') };
  }

  it('★ 同目标锁正持锁 → 跳过，不写状态', async () => {
    const world = setup();
    mkdirSync(world.paths.syncLock, { recursive: true });
    writeFileSync(join(world.paths.syncLock, 'target'), '9.9.9\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'owner'), 'other\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'heartbeat'), '', 'utf8');
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(result.action).toBe('noop');
    expect(world.installer.calls).toHaveLength(0);
    expect(existsSync(world.paths.syncState)).toBe(false);
    expect(logs.some((line) => line.includes('同一代（9.9.9）的自愈正持锁'))).toBe(true);
  });

  it('★ 心跳新鲜时目录 mtime 再旧也不算过期', async () => {
    const world = setup();
    mkdirSync(world.paths.syncLock, { recursive: true });
    writeFileSync(join(world.paths.syncLock, 'target'), '9.9.9\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'owner'), 'other\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'heartbeat'), '', 'utf8');
    const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
    utimesSync(world.paths.syncLock, old, old);
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(result.action).toBe('noop');
    expect(world.installer.calls).toHaveLength(0);
    expect(logs.some((line) => line.includes('当持锁者已崩'))).toBe(false);
  });

  it('★ 心跳过期 → 清锁重抢并完成同步', async () => {
    const world = setup();
    mkdirSync(world.paths.syncLock, { recursive: true });
    writeFileSync(join(world.paths.syncLock, 'target'), '8.8.8\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'owner'), 'other\n', 'utf8');
    const heartbeat = join(world.paths.syncLock, 'heartbeat');
    writeFileSync(heartbeat, '', 'utf8');
    const old = new Date(Date.now() - 20 * 60 * 1000);
    utimesSync(heartbeat, old, old);
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(result.action).toBe('synced');
    expect(world.installer.calls).toHaveLength(1);
    expect(logs.some((line) => line.includes('当持锁者已崩'))).toBe(true);
    expect(JSON.parse(readFileSync(world.paths.syncState, 'utf8')).state).toBe('ok');
  });

  it('★ 目标不同的锁等一轮再抢，锁还在就跳过', async () => {
    const world = setup();
    mkdirSync(world.paths.syncLock, { recursive: true });
    writeFileSync(join(world.paths.syncLock, 'target'), '1.1.1\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'owner'), 'other\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'heartbeat'), '', 'utf8');
    const slept: number[] = [];
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      sleep: (ms) => {
        slept.push(ms);
      },
      waitMs: 1000,
    });
    expect(result.action).toBe('noop');
    expect(world.installer.calls).toHaveLength(0);
    expect(slept).toEqual([1000]);
    expect(existsSync(world.paths.syncState)).toBe(false);
    expect(logs.some((line) => line.includes('等 1 秒再抢一次'))).toBe(true);
    expect(logs.some((line) => line.includes('另一代的自愈正持锁'))).toBe(true);
  });

  it('★ 目标不同的锁等一轮后锁被放掉就抢到并同步', async () => {
    const world = setup();
    mkdirSync(world.paths.syncLock, { recursive: true });
    writeFileSync(join(world.paths.syncLock, 'target'), '1.1.1\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'owner'), 'other\n', 'utf8');
    writeFileSync(join(world.paths.syncLock, 'heartbeat'), '', 'utf8');
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      sleep: () => {
        rmSync(world.paths.syncLock, { recursive: true, force: true });
      },
      waitMs: 1000,
    });
    expect(result.action).toBe('synced');
    expect(world.installer.calls).toHaveLength(1);
    expect(existsSync(world.paths.syncLock)).toBe(false);
  });

  it('★ 旧格式文件锁：活 pid 当持锁，死 pid 或损坏按过期', async () => {
    const world = setup();
    writeFileSync(world.paths.syncLock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), 'utf8');
    const live = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(live.action).toBe('noop');
    expect(world.installer.calls).toHaveLength(0);
    expect(existsSync(world.paths.syncState)).toBe(false);
    writeFileSync(world.paths.syncLock, JSON.stringify({ pid: 2147483646, at: new Date().toISOString() }), 'utf8');
    const dead = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(dead.action).toBe('synced');
    expect(world.installer.calls).toHaveLength(1);
    writeInstalled(world.paths, '0.0.1');
    writeFileSync(world.paths.syncLock, 'not json', 'utf8');
    const broken = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(broken.action).toBe('synced');
    expect(world.installer.calls).toHaveLength(2);
  });

  it('★ 锁被换主人后原持锁者不删别人的锁', async () => {
    const world = setup();
    const installer = installWith(world.paths, '9.9.9', 0, () => {
      writeFileSync(join(world.paths.syncLock, 'target'), 'other-target\n', 'utf8');
      writeFileSync(join(world.paths.syncLock, 'owner'), 'someone-else\n', 'utf8');
    });
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(result.action).toBe('synced');
    expect(existsSync(world.paths.syncLock)).toBe(true);
    expect(readFileSync(join(world.paths.syncLock, 'owner'), 'utf8').trim()).toBe('someone-else');
  });

  it('★ 建不出锁时写 failed 并给出原因', async () => {
    const world = setup();
    const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
    if (uid === 0 || uid === -1) return;
    chmodSync(world.paths.diy, 0o500);
    const logs: string[] = [];
    let result;
    try {
      result = await seedWorkshop({
        mode: 'sync',
        packageRoot: world.packageRoot,
        shellRoot: world.shell,
        env: world.env,
        install: world.installer.install,
        detachSync: () => {},
        log: (line) => logs.push(line),
        waitMs: 0,
      });
    } finally {
      chmodSync(world.paths.diy, 0o755);
    }
    expect(result).toEqual({ exitCode: 1, action: 'failed', version: '9.9.9' });
    expect(world.installer.calls).toHaveLength(0);
    expect(logs.some((line) => line.includes('建不出自愈锁'))).toBe(true);
  });

  it('★ 锁元数据写失败按未获锁处理并清掉自己刚建的锁', async () => {
    for (const broken of ['target', 'owner', 'heartbeat']) {
      const world = setup();
      const result = await acquireLock(
        {
          paths: world.paths,
          log: () => {},
          sleep: () => {},
          waitMs: 0,
          now: () => Date.now(),
        },
        '9.9.9',
        (path, text) => {
          if (path === join(world.paths.syncLock, broken)) throw new Error('假的写锁失败');
          writeFileSync(path, text, 'utf8');
        },
      );
      expect(result).toEqual({ kind: 'unwritable', owner: '' });
      expect(existsSync(world.paths.syncLock)).toBe(false);
    }
  });

  it('★ 锁元数据写失败不删别人写入的 owner 锁', async () => {
    const world = setup();
    const result = await acquireLock(
      {
        paths: world.paths,
        log: () => {},
        sleep: () => {},
        waitMs: 0,
        now: () => Date.now(),
      },
      '9.9.9',
      (path, text) => {
        if (path === join(world.paths.syncLock, 'heartbeat')) {
          writeFileSync(join(world.paths.syncLock, 'owner'), 'someone-else\n', 'utf8');
          throw new Error('假的写锁失败');
        }
        writeFileSync(path, text, 'utf8');
      },
    );
    expect(result).toEqual({ kind: 'unwritable', owner: '' });
    expect(existsSync(world.paths.syncLock)).toBe(true);
    expect(readFileSync(join(world.paths.syncLock, 'owner'), 'utf8').trim()).toBe('someone-else');
  });

  it('★ 锁元数据写全才返回已获锁', async () => {
    const world = setup();
    const result = await acquireLock(
      {
        paths: world.paths,
        log: () => {},
        sleep: () => {},
        waitMs: 0,
        now: () => Date.now(),
      },
      '9.9.9',
    );
    expect(result.kind).toBe('acquired');
    expect(existsSync(world.paths.syncLock)).toBe(true);
    expect(readFileSync(join(world.paths.syncLock, 'target'), 'utf8').trim()).toBe('9.9.9');
    expect(readFileSync(join(world.paths.syncLock, 'owner'), 'utf8').trim()).toBe(result.owner);
    expect(existsSync(join(world.paths.syncLock, 'heartbeat'))).toBe(true);
  });
});

describe('seedWorkshop sync 同步与复核', () => {
  function setup(installed = '0.0.1'): {
    root: string;
    env: RootEnv;
    paths: WorkshopPaths;
    shell: string;
    packageRoot: string;
    installer: ReturnType<typeof installWith>;
  } {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9');
    const packageRoot = packageRootOf(root);
    seedManifest(paths, installed);
    return { root, env, paths, shell, packageRoot, installer: installWith(paths, '9.9.9') };
  }

  it('★ 退出码 0 但复核版本不符 → failed，不写 ok', async () => {
    const world = setup();
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: () => 0,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(result.exitCode).toBe(1);
    expect(result.action).toBe('failed');
    const state = JSON.parse(readFileSync(world.paths.syncState, 'utf8'));
    expect(state.state).toBe('failed');
    expect(state.reason).toContain('install 之后复核仍不同代');
    expect(state.reason).toContain('core=0.0.1');
    expect(existsSync(world.paths.syncLock)).toBe(false);
  });

  it('★ 退出码非 0 但复核版本全等 → 仍写 ok', async () => {
    const world = setup();
    const installer = installWith(world.paths, '9.9.9', 1);
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(result).toEqual({ exitCode: 0, action: 'synced', version: '9.9.9' });
    const state = JSON.parse(readFileSync(world.paths.syncState, 'utf8'));
    expect(state).toMatchObject({ state: 'ok', version: '9.9.9' });
  });

  it('★ full 带基准时沿用装后版本判据：退出码非 0 但版本全等仍 synced', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9');
    const packageRoot = packageRootOf(root);
    seedManifest(paths);
    const installer = installWith(paths, '9.9.9', 1);
    const result = await seedWorkshop({
      mode: 'full',
      packageRoot,
      shellRoot: shell,
      env,
      install: installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(result).toEqual({ exitCode: 0, action: 'synced', version: '9.9.9' });
    expect(JSON.parse(readFileSync(paths.syncState, 'utf8'))).toMatchObject({
      state: 'ok',
      version: '9.9.9',
    });
  });

  it('★ 安装期间状态是 syncing，装完写 ok', async () => {
    const world = setup();
    const seen: string[] = [];
    const installer = installWith(world.paths, '9.9.9', 0, () => {
      seen.push(JSON.parse(readFileSync(world.paths.syncState, 'utf8')).state);
    });
    await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(seen).toEqual(['syncing']);
    expect(JSON.parse(readFileSync(world.paths.syncState, 'utf8')).state).toBe('ok');
  });

  it('★ 重写清单只改目标三项与原语，保留其它字段', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9', '1.2.3');
    const packageRoot = packageRootOf(root);
    writeJson(paths.manifest, {
      name: 'dsh-workbench-diy',
      version: '0.0.0',
      private: true,
      description: 'keep',
      scripts: { build: 'x' },
      devDependencies: { 'extra-lib': '1.0.0', '@dsh-workbench/core': '^0.1.0' },
      pnpm: { overrides: { 'extra-lib': '2.0.0' }, other: true },
    });
    writeInstalled(paths, '0.0.1');
    const installer = installWith(paths, '9.9.9');
    await seedWorkshop({
      mode: 'sync',
      packageRoot,
      shellRoot: shell,
      env,
      install: installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    const manifest = JSON.parse(readFileSync(paths.manifest, 'utf8'));
    expect(manifest.description).toBe('keep');
    expect(manifest.scripts).toEqual({ build: 'x' });
    expect(manifest.devDependencies['extra-lib']).toBe('1.0.0');
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe('^9.9.9');
    expect(manifest.devDependencies['@dsh-workbench/module-tools']).toBe('^9.9.9');
    expect(manifest.devDependencies['@dsh-workbench/shared']).toBe('^9.9.9');
    expect(manifest.devDependencies['@deepseek-ai/dsh-client-ui-primitives']).toBe('1.2.3');
    expect(manifest.pnpm.overrides['extra-lib']).toBe('2.0.0');
    expect(manifest.pnpm.overrides['@dsh-workbench/core']).toBe('^9.9.9');
    expect(manifest.pnpm.overrides['@deepseek-ai/dsh-client-ui-primitives']).toBeUndefined();
    expect(manifest.pnpm.other).toBe(true);
  });

  it('★ 工坊根清单坏了 → failed 带原因、不装依赖、放锁', async () => {
    const world = setup();
    writeFileSync(world.paths.manifest, '{broken', 'utf8');
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      waitMs: 0,
    });
    expect(result.action).toBe('failed');
    const state = JSON.parse(readFileSync(world.paths.syncState, 'utf8'));
    expect(state.state).toBe('failed');
    expect(state.reason).toContain('工坊根清单读不了');
    expect(world.installer.calls).toHaveLength(0);
    expect(existsSync(world.paths.syncLock)).toBe(false);
  });

  it('★ 同版本失败退避窗口内 sync 不重试且不改状态', async () => {
    const world = setup();
    const now = Date.now();
    writeStateAt(world.paths, new Date(now - 1000).toISOString());
    const before = readFileSync(world.paths.syncState, 'utf8');
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      now: () => now,
      waitMs: 0,
    });
    expect(result.action).toBe('noop');
    expect(world.installer.calls).toHaveLength(0);
    expect(readFileSync(world.paths.syncState, 'utf8')).toBe(before);
    expect(logs.some((line) => line.includes('一小时退避窗口内'))).toBe(true);
  });

  it('★ 仓库副本天然同代：不装依赖直接写 ok', async () => {
    const root = makeRoot();
    const repo = join(root, 'repo');
    writeJson(join(repo, 'package.json'), { name: 'repo' });
    const packageRoot = join(repo, 'packages', 'core');
    writePackage(packageRoot, '9.9.9');
    writePackage(join(repo, 'packages', 'module-tools'), '9.9.9');
    writePackage(join(repo, 'packages', 'shared'), '9.9.9');
    const { env, paths } = workspaceOf(root);
    const shell = shellRootOf(root, '9.9.9');
    seedManifest(paths, '9.9.9');
    const installer = installWith(paths, '9.9.9');
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot,
      shellRoot: shell,
      env,
      install: installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(result.action).toBe('synced');
    expect(installer.calls).toHaveLength(0);
    expect(JSON.parse(readFileSync(paths.syncState, 'utf8')).state).toBe('ok');
    expect(logs.some((line) => line.includes('天然同代'))).toBe(true);
  });

  it('★ 没基准 / 缺清单 / 基准读不到版本都不动或失败', async () => {
    const root = makeRoot();
    const { env, paths } = workspaceOf(root);
    const packageRoot = packageRootOf(root);
    const detach = detachRecorder();
    const installer = installWith(paths, '9.9.9');
    const noBase = await seedWorkshop({
      mode: 'sync',
      packageRoot,
      shellRoot: '',
      env,
      install: installer.install,
      detachSync: detach.detachSync,
      waitMs: 0,
    });
    expect(noBase.action).toBe('noop');
    const missing = await seedWorkshop({
      mode: 'sync',
      packageRoot,
      shellRoot: shellRootOf(root, '9.9.9'),
      env,
      install: installer.install,
      detachSync: detach.detachSync,
      waitMs: 0,
    });
    expect(missing.action).toBe('noop');
    seedManifest(paths, '0.0.1');
    const shell = join(root, 'unreadable-shell');
    writeJson(join(shell, 'package.json'), { name: 'core' });
    const logs: string[] = [];
    const unreadable = await seedWorkshop({
      mode: 'sync',
      packageRoot,
      shellRoot: shell,
      env,
      install: installer.install,
      detachSync: detach.detachSync,
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(unreadable).toEqual({ exitCode: 1, action: 'failed' });
    expect(logs.some((line) => line.includes('里读不到版本'))).toBe(true);
    expect(installer.calls).toHaveLength(0);
    expect(detach.calls).toHaveLength(0);
  });

  it('★ install 抛错时写 failed 并带上原因', async () => {
    const world = setup();
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: () => {
        throw new Error('找不到 pnpm：测试');
      },
      detachSync: () => {},
      waitMs: 0,
    });
    expect(result.action).toBe('failed');
    const state = JSON.parse(readFileSync(world.paths.syncState, 'utf8'));
    expect(state.state).toBe('failed');
    expect(state.reason).toBe('找不到 pnpm：测试');
    expect(existsSync(world.paths.syncLock)).toBe(false);
  });

  it('★ .sync.json 写不进仍按实装版本判成功，seed log 留告警', async () => {
    const world = setup();
    mkdirSync(world.paths.syncState, { recursive: true });
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: world.installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(result).toEqual({ exitCode: 0, action: 'synced', version: '9.9.9' });
    expect(world.installer.calls).toHaveLength(1);
    expect(existsSync(world.paths.syncLock)).toBe(false);
    expect(
      logs.some((line) => line.includes('自愈状态没写成') && line.includes(world.paths.syncState)),
    ).toBe(true);
  });

  it('★ .sync.json 写不进不改失败判定', async () => {
    const world = setup();
    mkdirSync(world.paths.syncState, { recursive: true });
    const installer = installWith(world.paths, '0.0.1');
    const logs: string[] = [];
    const result = await seedWorkshop({
      mode: 'sync',
      packageRoot: world.packageRoot,
      shellRoot: world.shell,
      env: world.env,
      install: installer.install,
      detachSync: () => {},
      log: (line) => logs.push(line),
      waitMs: 0,
    });
    expect(result).toEqual({ exitCode: 1, action: 'failed', version: '9.9.9' });
    expect(installer.calls).toHaveLength(1);
    expect(logs.some((line) => line.includes('自愈状态没写成'))).toBe(true);
  });
});

describe('workshopSeedPlanOf', () => {
  it('★ 装出来的副本且工坊未就绪才给 full，env 显式带自定义根', () => {
    const root = makeRoot();
    const custom = join(root, 'custom-workbench');
    const env: RootEnv = { DSH_HOME: root, DSH_WORKBENCH_HOME: custom };
    const repoRoot = join(root, 'repo');
    const repoPackage = join(repoRoot, 'packages', 'core');
    writePackage(repoPackage, '0.2.0');
    const repoPlan = workshopSeedPlanOf({ packageRoot: repoPackage, env });
    expect(repoPlan.modes).toEqual(['entry']);
    expect(repoPlan.env).toEqual({
      DSH_HOME: root,
      DSH_WORKBENCH_HOME: custom,
      DSH_WB_SHELL_ROOT: repoPackage,
    });
    expect(repoPlan.log).toBe(join(custom, 'seed.log'));
    expect(repoPlan.paths.diy).toBe(join(custom, 'diy'));
    const installedPackage = join(root, 'profile', 'node_modules', '@dsh-workbench', 'core');
    writePackage(installedPackage, '0.2.0');
    const notReady = workshopSeedPlanOf({ packageRoot: installedPackage, env });
    expect(notReady.modes).toEqual(['entry', 'full']);
    writeJson(join(custom, 'diy', 'package.json'), { name: 'dsh-workbench-diy' });
    mkdirSync(join(custom, 'diy', 'node_modules'), { recursive: true });
    const ready = workshopSeedPlanOf({ packageRoot: installedPackage, env });
    expect(ready.modes).toEqual(['entry']);
  });
});
