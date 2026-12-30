import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPlan } from '@dsh-workbench/shared/host-internal/data';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { extensionNeedOf } from '@dsh-workbench/shared/testing';
import { createAdapterSet } from '../index.js';

const homes: string[] = [];

function homeWithCli(version: string): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-visibility-seam-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'workbench', 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }), 'utf8');
  return home;
}

function writeSite(home: string, name: string, version: string): void {
  const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'opencli-plugin.json'), JSON.stringify({ name, version }), 'utf8');
  fs.writeFileSync(path.join(dir, 'issues.js'), 'x', 'utf8');
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

describe('AdapterSet · 2.2.x 已装扩展可见性', () => {
  it('探针分出已装、未装、版本旧、缺命令四类状态', async () => {
    const home = homeWithCli('2.2.0');
    writeSite(home, 'oksite', '1.0.0');
    writeSite(home, 'oldsite', '1.0.0');
    writeSite(home, 'partial', '1.0.0');
    const fake = createFakeShell((call) => {
      if (call.command.endsWith(' list --catalog -f json')) {
        return {
          stdout: JSON.stringify([
            { site: 'oksite', name: 'issues' },
            { site: 'oldsite', name: 'issues' },
            { site: 'partial', name: 'issues' },
          ]),
        };
      }
      if (call.command.includes('npm ls')) {
        return { stdout: JSON.stringify({ dependencies: { 'opencli-plugin-oldsite': { version: '0.5.0' } } }) };
      }
      return {};
    });
    const set = createAdapterSet({ get: () => undefined } as never, {
      seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-visibility-seam' }),
    });
    const needs = [
      extensionNeedOf('oksite', { commands: ['issues'] }),
      extensionNeedOf('absent', { commands: ['issues'] }),
      extensionNeedOf('oldsite', {
        version: '2.0.0',
        commands: ['issues'],
        sources: [{ kind: 'npm', package: 'opencli-plugin-oldsite' }],
      }),
      extensionNeedOf('partial', { commands: ['issues', 'detail'] }),
    ];

    const [capability] = await set.probe.probeUnits({
      seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-visibility-seam' }),
      runtimeCommands: { 'fake-runtime': 'opencli' },
      units: [{ unit: 'u', needs }],
      force: true,
    });
    const stateOf = (name: string) => capability?.needs.find((state) => state.kind === 'extension' && state.name === name);

    expect(stateOf('oksite')).toMatchObject({ status: 'ok' });
    expect(stateOf('absent')).toMatchObject({ status: 'missing' });
    expect(stateOf('oldsite')).toMatchObject({ status: 'unsatisfied', installed: '1.0.0' });
    expect(stateOf('partial')).toMatchObject({ status: 'outdated', missing: ['detail'] });
    expect(fake.commands().join(' ')).not.toContain('plugin list');
  });

  it('供给口按 CLI 目录给出站点清单与命令，供工坊 recon 使用', async () => {
    const home = homeWithCli('2.2.0');
    writeSite(home, 'demo', '1.0.0');
    const fake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json')
        ? { stdout: JSON.stringify([{ site: 'demo', name: 'issues' }]) }
        : {},
    );
    const set = createAdapterSet({ get: () => undefined } as never, {
      seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-visibility-seam' }),
    });

    await expect(set.supply.modules.installedPluginSites?.()).resolves.toEqual([
      { name: 'demo', version: '1.0.0', commands: ['issues'] },
    ]);
  });

  it('★ 命令面读不出时，供给口按站点声明回退', async () => {
    const home = homeWithCli('2.2.0');
    writeSite(home, 'demo', '1.0.0');
    const set = createAdapterSet({ get: () => undefined } as never, {});

    await expect(set.supply.modules.installedPluginSites?.()).resolves.toEqual([
      { name: 'demo', version: '1.0.0', commands: ['issues'] },
    ]);
  });

  it('★ 2.2.x 供给口的命令名以 CLI 目录为准，不看站点文件名', async () => {
    const home = homeWithCli('2.2.0');
    writeSite(home, 'demo', '1.0.0');
    const fake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json')
        ? { stdout: JSON.stringify([{ site: 'demo', name: 'builds' }]) }
        : {},
    );
    const set = createAdapterSet({ get: () => undefined } as never, {
      seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-visibility-seam' }),
    });

    await expect(set.supply.modules.installedPluginSites?.()).resolves.toEqual([
      { name: 'demo', version: '1.0.0', commands: ['builds'] },
    ]);
  });

  it('★ 2.2.x 安装计划真的落下包与站点链接，探针立刻看到命令', async () => {
    const home = homeWithCli('2.2.0');
    const packageDir = path.join(
      home,
      'workbench',
      'opencli',
      'plugins-npm',
      'node_modules',
      'opencli-plugin-demo',
    );
    fs.mkdirSync(packageDir, { recursive: true });
    fs.writeFileSync(
      path.join(packageDir, 'opencli-plugin.json'),
      JSON.stringify({ name: 'demo', version: '1.0.0' }),
      'utf8',
    );
    fs.writeFileSync(path.join(packageDir, 'issues.js'), 'x', 'utf8');
    const installFake = createFakeShell(() => ({}));
    const installSeam = createSeam({ shell: installFake.shell, runtimeRoot: '/tmp/wb-install-seam' });
    const set = createAdapterSet({ get: () => undefined } as never, { seam: installSeam });
    const plan = set.supply.env.pluginInstallPlan({
      spec: 'opencli-plugin-demo@1.2.3',
      command: 'opencli',
      registry: 'https://registry.example.com',
      pluginName: 'demo',
    });
    if (!plan.ok) throw new Error('应该解析得出');

    await runPlan(plan.steps, { seam: installSeam, intent: { kind: 'product' } });

    const site = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
    expect(fs.lstatSync(site).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(path.join(site, 'opencli-plugin.json'))).toBe(true);
    expect(installFake.commands().join(' ')).not.toMatch(/\bplugin (?:install|uninstall)\b/);
    const probeFake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json')
        ? { stdout: JSON.stringify([{ site: 'demo', name: 'issues', access: 'read' }]) }
        : {},
    );
    const [capability] = await set.probe.probeUnits({
      seam: createSeam({ shell: probeFake.shell, runtimeRoot: '/tmp/wb-install-seam' }),
      runtimeCommands: { 'fake-runtime': 'opencli' },
      units: [
        {
          unit: 'u',
          needs: [extensionNeedOf('demo', { commands: ['issues'] })],
        },
      ],
      force: true,
    });

    expect(capability?.needs.find((state) => state.name === 'demo')).toMatchObject({ status: 'ok' });
  });

  it('装包失败 → 不留下半截站点链接', async () => {
    const home = homeWithCli('2.2.0');
    const failFake = createFakeShell([{ exitCode: 1, stderr: 'registry down' }]);
    const seam = createSeam({ shell: failFake.shell, runtimeRoot: '/tmp/wb-install-seam' });
    const set = createAdapterSet({ get: () => undefined } as never, { seam });
    const plan = set.supply.env.pluginInstallPlan({
      spec: 'opencli-plugin-demo@1.2.3',
      command: 'opencli',
      registry: 'https://registry.example.com',
      pluginName: 'demo',
    });
    if (!plan.ok) throw new Error('应该解析得出');

    await expect(runPlan(plan.steps, { seam, intent: { kind: 'product' } })).rejects.toThrow();
    const site = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
    expect(fs.existsSync(site)).toBe(false);
  });

  it('★ 2.2.x 卸载先删站点链接不跟随目标，再按包名删包', async () => {
    const home = homeWithCli('2.2.0');
    const packageDir = path.join(
      home,
      'workbench',
      'opencli',
      'plugins-npm',
      'node_modules',
      'opencli-plugin-demo',
    );
    fs.mkdirSync(packageDir, { recursive: true });
    fs.writeFileSync(
      path.join(packageDir, 'opencli-plugin.json'),
      JSON.stringify({ name: 'demo', version: '1.0.0' }),
      'utf8',
    );
    const site = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
    fs.mkdirSync(path.dirname(site), { recursive: true });
    fs.symlinkSync(packageDir, site, 'junction');
    const seam = createSeam({ shell: createFakeShell(() => ({})).shell, runtimeRoot: '/tmp/wb-remove-seam' });
    const set = createAdapterSet({ get: () => undefined } as never, { seam });

    const linkOnly = set.supply.env.resolvePluginSource(undefined, process.env, {
      command: 'opencli',
      plugin: 'demo',
      mode: 'remove',
    });
    if (!linkOnly.ok) throw new Error('应该解析得出');
    await runPlan(linkOnly.steps, { seam, intent: { kind: 'product' } });

    expect(fs.existsSync(site)).toBe(false);
    expect(fs.existsSync(path.join(packageDir, 'opencli-plugin.json'))).toBe(true);

    fs.symlinkSync(packageDir, site, 'junction');
    const withPackage = set.supply.env.resolvePluginSource(undefined, process.env, {
      command: 'opencli',
      plugin: 'demo',
      package: 'opencli-plugin-demo',
      mode: 'remove',
    });
    if (!withPackage.ok) throw new Error('应该解析得出');
    await runPlan(withPackage.steps, { seam, intent: { kind: 'product' } });

    expect(fs.existsSync(site)).toBe(false);
    expect(fs.existsSync(packageDir)).toBe(false);
  });

  it('★ 2.2.x 过期更新带着来源计划步骤，不只一行命令', async () => {
    const home = homeWithCli('2.2.0');
    writeSite(home, 'gitsite', '1.0.0');
    writeSite(home, 'localsite', '1.0.0');
    const fake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json')
        ? {
            stdout: JSON.stringify([
              { site: 'gitsite', name: 'issues' },
              { site: 'localsite', name: 'issues' },
            ]),
          }
        : {},
    );
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-update-seam' });
    const set = createAdapterSet({ get: () => undefined } as never, { seam });
    const [capability] = await set.probe.probeUnits({
      seam,
      runtimeCommands: { 'fake-runtime': 'opencli' },
      units: [
        {
          unit: 'u',
          needs: [
            extensionNeedOf('gitsite', {
              commands: ['issues', 'detail'],
              sources: [{ kind: 'git', url: 'git@x:gitsite.git' }],
            }),
            extensionNeedOf('localsite', {
              commands: ['issues', 'detail'],
              sources: [{ kind: 'local', path: '/opt/localsite' }],
            }),
          ],
        },
      ],
      force: true,
    });
    const stateOf = (name: string) =>
      capability?.needs.find((state) => state.kind === 'extension' && state.name === name);
    const gitState = stateOf('gitsite');
    const localState = stateOf('localsite');

    expect(gitState).toMatchObject({ status: 'outdated' });
    expect(gitState?.steps?.some((step) => step.kind === 'run' && step.line.includes('git clone'))).toBe(true);
    expect(gitState?.steps?.some((step) => step.kind === 'link')).toBe(true);
    expect(localState).toMatchObject({ status: 'outdated' });
    expect(localState?.steps).toEqual([
      {
        kind: 'link',
        target: '/opt/localsite',
        path: path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'localsite'),
        category: 'finish',
      },
    ]);
  });
});
