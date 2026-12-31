import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { readPluginSites } from '../plugin-sites.js';

const homes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function seamFor(fake: ReturnType<typeof createFakeShell>) {
  return createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });
}

function adapterHome(sites: Record<string, readonly string[]>): void {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sites-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  for (const [name, commands] of Object.entries(sites)) {
    const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'opencli-plugin.json'), JSON.stringify({ name, version: '1.0.0' }), 'utf8');
    for (const command of commands) fs.writeFileSync(path.join(dir, `${command}.js`), '', 'utf8');
  }
}

const json = (value: unknown) => ({ stdout: JSON.stringify(value) });

describe('readPluginSites', () => {
  it('★ 合成只认站点声明且命令面里存在的命令；声明了却缺失的点名报出来', async () => {
    adapterHome({ inventory: ['builds', 'build', 'gone'], deploy: ['applications'] });
    const fake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json')
        ? json([
            { site: 'inventory', name: 'builds' },
            { site: 'inventory', name: 'build' },
            { site: 'inventory', name: 'extra' },
            { site: 'deploy', name: 'applications' },
            { site: '12306', name: 'login' },
          ])
        : {},
    );

    const result = await readPluginSites({
      seam: seamFor(fake),
      command: 'opencli',
      platform: 'linux',
    });

    expect(result.ok).toBe(true);
    expect(fake.commands()).toEqual(["'opencli' list --catalog -f json"]);
    const inventory = result.sites.find((site) => site.name === 'inventory');
    expect(inventory?.declared).toEqual(['build', 'builds', 'gone']);
    expect(inventory?.commands).toEqual(['builds', 'build', 'extra']);
    expect(result.sets.find((set) => set.plugin === 'inventory')?.commands.map((one) => one.name)).toEqual([
      'build',
      'builds',
    ]);
    expect(result.sets.flatMap((set) => set.commands).some((one) => one.name === 'extra')).toBe(false);
    expect(result.problems.join('\n')).toContain('gone');
  });

  it('★ 命令面失败：仍带站点文件里的声明命令（供给端口可回退），失败原因带退出码', async () => {
    adapterHome({ inventory: ['builds'] });
    const fake = createFakeShell([{ exitCode: 1, stderr: 'opencli: command not found' }]);

    const result = await readPluginSites({
      seam: seamFor(fake),
      command: 'opencli',
      platform: 'linux',
    });

    expect(result.ok).toBe(false);
    expect(result.failure).toContain('退出码 1');
    expect(result.failure).toContain('command not found');
    expect(result.sites[0]).toMatchObject({ name: 'inventory', declared: ['builds'], commands: [] });
  });

  it('★ 可执行路径带空格 → 整段按平台转义后仍能读出命令', async () => {
    adapterHome({ demo: [] });
    const command = 'C:\\Users\\John Smith\\.dsh\\workbench\\opencli\\bin\\opencli.cmd';
    const fake = createFakeShell((call) =>
      call.command === `'${command}' list --catalog -f json`
        ? json([{ site: 'demo', name: 'issues' }])
        : { exitCode: 1 },
    );

    const result = await readPluginSites({ seam: seamFor(fake), command, platform: 'win32' });

    expect(result.ok).toBe(true);
    expect(fake.commands()[0]).toBe(`'${command}' list --catalog -f json`);
    expect(result.sites[0]?.commands).toEqual(['issues']);
  });

  it('没装站点 → 一条命令都不跑，直接回空清单', async () => {
    adapterHome({});
    const fake = createFakeShell([]);

    const result = await readPluginSites({ seam: seamFor(fake), command: 'opencli', platform: 'linux' });

    expect(result).toMatchObject({ ok: true, sites: [], sets: [], problems: [] });
    expect(fake.calls).toEqual([]);
  });
});

describe('命令面解析与归属的边界', () => {
  it('args 里非对象、空名与缺省 type 的项被跳过或填默认值', async () => {
    const { parseCommandRows } = await import('../plugin-sites.js');
    const rows = parseCommandRows(
      JSON.stringify([
        { site: 'demo', name: 'run', args: [null, 'bad', { name: '' }, { name: 'target', default: 'all' }] },
      ]),
    );
    expect(rows?.[0]?.args).toEqual([
      expect.objectContaining({ name: 'target', type: 'string', defaultValue: 'all' }),
    ]);
    expect(parseCommandRows(JSON.stringify({ noCommands: true }))).toBeUndefined();
  });

  it('归属：声明命令缺失、全部缺失与命令面为空都点名', async () => {
    const { attributeCommands } = await import('../plugin-sites.js');
    const row = {
      site: 'demo',
      name: 'known',
      description: '',
      access: '',
      browser: false,
      siteSession: '',
      args: [],
    };
    const partial = attributeCommands([{ name: 'demo', version: '1', commands: ['known', 'missing'] }], [row]);
    expect(partial.problems.join('\n')).toContain('missing');
    expect(partial.sets[0]?.commands.map((one) => one.name)).toEqual(['known']);
    const none = attributeCommands([{ name: 'demo', version: '1', commands: ['missing'] }], [row]);
    expect(none.problems.join('\n')).toContain('没有任何一条能归属');
    const noRows = attributeCommands([{ name: 'demo', version: '1', commands: [] }], []);
    expect(noRows.problems.join('\n')).toContain('一条命令都没有');
  });

  it('命令面启动抛错与空 stderr 退出都如实报失败', async () => {
    adapterHome({ demo: ['run'] });
    const throwing = {
      run: () => Promise.reject(new Error('spawn failed')),
    } as never;
    const launched = await readPluginSites({ seam: throwing, command: 'opencli', platform: 'linux' });
    expect(launched.failure).toContain('spawn failed');
    const empty = createFakeShell([{ exitCode: 2, stdout: '', stderr: '' }]);
    const failed = await readPluginSites({ seam: seamFor(empty), command: 'opencli', platform: 'linux' });
    expect(failed.failure).toBe("'opencli' list --catalog -f json 退出码 2");
  });
});
