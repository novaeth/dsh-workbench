import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { WORKBENCH_SEAM, createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeProcesses, createFakeShell, extensionNeedOf } from '@dsh-workbench/shared/testing';
import { createAdapterSet } from '../index.js';
import type { RuntimeDataReader } from '@dsh-workbench/adapter-runtime';

const homes: string[] = [];
const ENV_KEYS = ['PATH', 'Path', 'DSH_WB_NODE', 'DSH_WB_PNPM', 'npm_config_cache'];
const ENV_BEFORE = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

const COOKIE = {
  origin: 'https://x.example.com',
  request: { method: 'GET' as const, path: '/api/balance' },
  response: { kind: 'json' as const, path: 'data' },
};

function homeWithCli(version: string): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-migration-seam-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'workbench', 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }), 'utf8');
  return home;
}

function writeManifest(dir: string, name: string, version: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'opencli-plugin.json'), JSON.stringify({ name, version }), 'utf8');
}

function linkSite(home: string, oldSite: string, target: string): void {
  const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'plugins');
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync(target, path.join(dir, oldSite), process.platform === 'win32' ? 'junction' : 'dir');
}

function newSite(home: string, site: string): string {
  return path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', site);
}

function oldSite(home: string, site: string): string {
  return path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'plugins', site);
}

function fixture(home: string): { readonly channelSource: string; readonly packageDir: string } {
  const channelSource = path.join(
    home,
    'workbench',
    'opencli',
    'plugins-npm',
    'plugins',
    'opencli-plugin-workbench',
  );
  writeManifest(channelSource, 'workbench', '0.2.0');
  linkSite(home, 'workbench', channelSource);
  const packageDir = path.join(
    home,
    'workbench',
    'opencli',
    'plugins-npm',
    'node_modules',
    'opencli-plugin-demo',
  );
  writeManifest(packageDir, 'demo', '1.0.0');
  fs.writeFileSync(path.join(packageDir, 'issues.js'), 'x', 'utf8');
  linkSite(home, 'demo', packageDir);
  return { channelSource, packageDir };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const key of ENV_KEYS) {
    const value = ENV_BEFORE[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function hostSeamOf(fake: ReturnType<typeof createFakeShell>): ReturnType<typeof createSeam> {
  const processes = createFakeProcesses(Array.from({ length: 8 }, () => ({})));
  return createSeam({
    shell: fake.shell,
    runtimeRoot: '/tmp/wb-migration-seed',
    allowHost: true,
    processes: processes.host,
  });
}

async function seedOf(
  set: ReturnType<typeof createAdapterSet>,
  seam: ReturnType<typeof createSeam>,
): Promise<void> {
  const ctx = {
    get: (key: string) => (key === WORKBENCH_SEAM ? seam : undefined),
  } as unknown as DshHostContext;
  set.runtime.seed(ctx, { corePackageUrl: import.meta.url, log: () => {} });
  await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('AdapterSet · 旧插件一次性升级', () => {
  it('★ 首次升级接入站点并清掉旧目录；通道与扩展探测可用', async () => {
    const home = homeWithCli('2.2.0');
    const { channelSource, packageDir } = fixture(home);
    const fake = createFakeShell((call) => {
      if (call.command.endsWith(' list --catalog -f json')) {
        return { stdout: JSON.stringify([{ site: 'demo', name: 'issues' }]) };
      }
      if (call.command.includes('workbench') && call.command.includes('fetch')) {
        return { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: { balance: 3 } } } }) };
      }
      return {};
    });
    const seam = hostSeamOf(fake);
    const set = createAdapterSet({ get: () => undefined } as never, { seam });

    await seedOf(set, seam);

    expect(fs.realpathSync(newSite(home, 'workbench'))).toBe(fs.realpathSync(channelSource));
    expect(fs.realpathSync(newSite(home, 'demo'))).toBe(fs.realpathSync(packageDir));
    expect(fs.existsSync(oldSite(home, 'workbench'))).toBe(false);
    expect(fs.existsSync(oldSite(home, 'demo'))).toBe(false);
    expect(fs.existsSync(path.dirname(oldSite(home, 'demo')))).toBe(false);

    const result = await (set.data as RuntimeDataReader).request(COOKIE);
    expect(result).toEqual({ ok: true, data: { balance: 3 } });
    const [capability] = await set.probe.probeUnits({
      seam,
      runtimeCommands: { 'fake-runtime': 'opencli' },
      units: [{ unit: 'u', needs: [extensionNeedOf('demo', { commands: ['issues'] })] }],
      force: true,
    });
    expect(capability?.needs.find((state) => state.name === 'demo')).toMatchObject({ status: 'ok' });
    expect(fake.commands().join(' ')).not.toContain('plugin install');
  });

  it('★ 升级幂等，重复启动不动已经接好的站点', async () => {
    const home = homeWithCli('2.2.0');
    const { packageDir } = fixture(home);
    const seam = hostSeamOf(createFakeShell(() => ({})));
    const set = createAdapterSet({ get: () => undefined } as never);

    await seedOf(set, seam);
    const before = {
      channel: fs.readlinkSync(newSite(home, 'workbench')),
      demo: fs.readlinkSync(newSite(home, 'demo')),
    };
    await seedOf(set, seam);

    expect(fs.readlinkSync(newSite(home, 'workbench'))).toBe(before.channel);
    expect(fs.readlinkSync(newSite(home, 'demo'))).toBe(before.demo);
    expect(fs.existsSync(path.dirname(oldSite(home, 'demo')))).toBe(false);
    expect(fs.readFileSync(path.join(packageDir, 'opencli-plugin.json'), 'utf8')).toContain('demo');
  });

  it('坏掉的旧站点跳过且不阻塞，探测表现为缺失', async () => {
    const home = homeWithCli('2.2.0');
    const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'plugins');
    fs.mkdirSync(dir, { recursive: true });
    fs.symlinkSync(
      path.join(home, 'missing-target'),
      path.join(dir, 'broken'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const seam = hostSeamOf(createFakeShell(() => ({})));
    const set = createAdapterSet({ get: () => undefined } as never);

    await expect(seedOf(set, seam)).resolves.toBeUndefined();
    expect(fs.existsSync(newSite(home, 'broken'))).toBe(false);

    const probeFake = createFakeShell([{ stdout: '[]' }]);
    const [capability] = await set.probe.probeUnits({
      seam: createSeam({ shell: probeFake.shell, runtimeRoot: '/tmp/wb-migration-seam' }),
      runtimeCommands: { 'fake-runtime': 'opencli' },
      units: [{ unit: 'u', needs: [extensionNeedOf('broken', { commands: ['issues'] })] }],
      force: true,
    });
    expect(capability?.needs.find((state) => state.name === 'broken')).toMatchObject({ status: 'missing' });
  });

  it('★ 旧布局里是真实目录 → 搬到新站点，不让新链接指向已删的旧目录', async () => {
    const home = homeWithCli('2.2.0');
    const oldDir = oldSite(home, 'demo');
    writeManifest(oldDir, 'demo', '1.0.0');
    fs.writeFileSync(path.join(oldDir, 'issues.js'), 'x', 'utf8');
    const seam = hostSeamOf(createFakeShell((call) => {
      if (call.command.endsWith(' list --catalog -f json')) {
        return { stdout: JSON.stringify([{ site: 'demo', name: 'issues' }]) };
      }
      return {};
    }));
    const set = createAdapterSet({ get: () => undefined } as never, { seam });

    await seedOf(set, seam);

    expect(fs.existsSync(newSite(home, 'demo'))).toBe(true);
    expect(fs.lstatSync(newSite(home, 'demo')).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(newSite(home, 'demo'), 'issues.js'), 'utf8')).toBe('x');
    expect(fs.existsSync(path.dirname(oldDir))).toBe(false);
  });
});
