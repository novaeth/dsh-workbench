import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { attributeCommands, createPluginCatalog, parseCommandRows } from '../index.js';

const homes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function seamFor(fake: ReturnType<typeof createFakeShell>) {
  return createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });
}

const PLUGINS = [
  { name: 'inventory', version: '1.0.25', commands: ['builds', 'build'] },
  { name: 'deploy', version: '1.0.20', commands: ['applications'] },
];

const COMMANDS = [
  { site: 'inventory', name: 'builds', access: 'read', description: '构建列表' },
  { site: 'inventory', name: 'build', access: 'write', description: '一键构建' },
  { site: 'deploy', name: 'applications', access: 'read', description: '应用列表' },
  { site: '12306', name: 'login', access: 'write', description: '登录' },
];

const json = (value: unknown) => ({ stdout: JSON.stringify(value) });

function writeSite(home: string, name: string, version: string): void {
  const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'opencli-plugin.json'), JSON.stringify({ name, version }), 'utf8');
}

function adapterHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-catalog-adapter-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  writeSite(home, 'inventory', '1.0.25');
  writeSite(home, 'deploy', '1.0.20');
  return home;
}

describe('命令面的形状（真值以现场为准）', () => {
  it('list：site + name + access + args（type/required/default/choices/help）', () => {
    const rows = parseCommandRows(
      JSON.stringify([
        {
          command: 'inventory/build',
          site: 'inventory',
          name: 'build',
          description: '一键构建',
          access: 'write',
          browser: true,
          siteSession: 'persistent',
          args: [
            {
              name: 'enterprise',
              type: 'string',
              required: true,
              positional: false,
              valueRequired: false,
              choices: ['a', 'b'],
              default: null,
              help: '企业 ID',
            },
            { name: 'jobs', type: 'number', required: false, default: 3 },
          ],
        },
      ]),
    );
    expect(rows?.[0]?.site).toBe('inventory');
    expect(rows?.[0]?.access).toBe('write');
    expect(rows?.[0]?.browser).toBe(true);
    expect(rows?.[0]?.siteSession).toBe('persistent');
    expect(rows?.[0]?.args[0]).toEqual({
      name: 'enterprise',
      type: 'string',
      required: true,
      positional: false,
      valueRequired: false,
      choices: ['a', 'b'],
      help: '企业 ID',
    });
    expect(rows?.[0]?.args[1]).toEqual({
      name: 'jobs',
      type: 'number',
      required: false,
      positional: false,
      valueRequired: false,
      choices: [],
      defaultValue: 3,
      help: '',
    });
  });

  it('list：缺 site / name ⇒ 读不懂', () => {
    expect(parseCommandRows('{}')).toBeUndefined();
    expect(parseCommandRows('[{"site":"inventory"}]')).toBeUndefined();
  });
});

describe('★ 一条命令归给哪个站点：join 键是 site === 站点名', () => {
  it('各归各的，互不串台；命令面里别人的命令不落到这个站点头上', () => {
    const { sets, problems } = attributeCommands(PLUGINS, parseCommandRows(JSON.stringify(COMMANDS)) ?? []);
    expect(problems).toEqual([]);
    expect(sets.map((set) => set.plugin)).toEqual(['inventory', 'deploy']);
    expect(sets[0]?.commands.map((command) => command.name)).toEqual(['builds', 'build']);
    expect(sets[1]?.commands.map((command) => command.name)).toEqual(['applications']);
    expect(sets.flatMap((set) => set.commands).some((command) => command.plugin === '12306')).toBe(false);
  });

  it('站点自称有、命令面里没有 ⇒ 点名报出来，只合成能归属的那些', () => {
    const plugins = [{ name: 'inventory', version: '1.0.0', commands: ['builds', 'gone'] }];
    const { sets, problems } = attributeCommands(plugins, parseCommandRows(JSON.stringify(COMMANDS)) ?? []);
    expect(sets[0]?.commands.map((command) => command.name)).toEqual(['builds']);
    expect(problems.join('\n')).toContain('gone');
  });

  it('站点在、命令面里一条 site 对得上的都没有 ⇒ 归属不了（不是静默零工具）', () => {
    const plugins = [{ name: 'acme-permission', version: '0.1.0', commands: ['page-add'] }];
    const { sets, problems } = attributeCommands(plugins, parseCommandRows(JSON.stringify(COMMANDS)) ?? []);
    expect(sets).toEqual([]);
    expect(problems.join('\n')).toContain('acme-permission');
  });

  it('命令面本身是空的、站点却装着 ⇒ 报出来', () => {
    const { sets, problems } = attributeCommands(PLUGINS, []);
    expect(sets).toEqual([]);
    expect(problems.join('\n')).toContain('一条命令都没有');
  });

  it('★ browser / siteSession / domain 一路带到命令那一层', () => {
    const rows =
      parseCommandRows(
        JSON.stringify([
          {
            site: 'inventory',
            name: 'builds',
            description: '构建列表',
            access: 'read',
            browser: true,
            siteSession: 'ephemeral',
            domain: 'inventory.example.cn',
          },
        ]),
      ) ?? [];
    const { sets } = attributeCommands([{ name: 'inventory', version: '1.0.25', commands: ['builds'] }], rows);

    expect(sets[0]?.commands[0]).toMatchObject({
      browser: true,
      siteSession: 'ephemeral',
      domain: 'inventory.example.cn',
    });
  });
});

describe('探测：从 clis 站点读清单，命令面走 --catalog', () => {
  it('★ 从 clis 站点读清单，命令面走 --catalog，不碰 plugin list', async () => {
    adapterHome();
    const fake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json') ? json(COMMANDS) : {},
    );
    const catalog = createPluginCatalog({ seam: seamFor(fake), command: 'opencli' });

    const snapshot = await catalog.refresh();

    expect(snapshot.ok).toBe(true);
    expect(snapshot.sets.map((set) => set.plugin)).toEqual(['deploy', 'inventory']);
    expect(fake.commands()).toEqual(["'opencli' list --catalog -f json"]);
  });

  it('★ 本地站点内容变了，下一次 refresh 仍重读命令面', async () => {
    const home = adapterHome();
    let round = 0;
    const fake = createFakeShell((call) => {
      if (!call.command.endsWith(' list --catalog -f json')) return {};
      round += 1;
      const inventory = round === 1 ? 'builds' : 'deploys';
      return json([
        { site: 'inventory', name: inventory },
        { site: 'deploy', name: 'applications' },
      ]);
    });
    const catalog = createPluginCatalog({ seam: seamFor(fake), command: 'opencli' });

    const first = await catalog.refresh();
    fs.writeFileSync(
      path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'inventory', 'deploys.js'),
      'x',
      'utf8',
    );
    const second = await catalog.refresh();

    expect(first.sets.find((set) => set.plugin === 'inventory')?.commands.map((one) => one.name)).toEqual(['builds']);
    expect(second.sets.find((set) => set.plugin === 'inventory')?.commands.map((one) => one.name)).toEqual(['deploys']);
    expect(fake.commands().filter((line) => line === "'opencli' list --catalog -f json")).toHaveLength(2);
  });

  it('★ 命令面读不懂 ⇒ ok:false（不冒充零工具）', async () => {
    adapterHome();
    const fake = createFakeShell([{ stdout: 'boom' }]);
    const catalog = createPluginCatalog({ seam: seamFor(fake), command: 'opencli' });

    const snapshot = await catalog.refresh();

    expect(snapshot.ok).toBe(false);
    expect(snapshot.problems.join('\n')).toContain('list --catalog -f json');
  });

  it('命令面退出码非 0 ⇒ ok:false 且带原因', async () => {
    adapterHome();
    const fake = createFakeShell([{ exitCode: 1, stderr: 'opencli: command not found' }]);
    const catalog = createPluginCatalog({ seam: seamFor(fake), command: 'opencli' });

    const snapshot = await catalog.refresh();

    expect(snapshot.ok).toBe(false);
    expect(snapshot.problems.join('\n')).toContain('退出码 1');
    expect(snapshot.problems.join('\n')).toContain('command not found');
  });

  it('超时也算失败，认得出是超时', async () => {
    adapterHome();
    const fake = createFakeShell([{ timedOut: true }]);
    const catalog = createPluginCatalog({ seam: seamFor(fake), command: 'opencli', timeoutMs: 1000 });

    expect((await catalog.refresh()).problems.join('\n')).toContain('1 秒');
  });

  it('没有执行缝 ⇒ ok:false，说清是探不动不是没有', async () => {
    adapterHome();
    const catalog = createPluginCatalog({ command: 'opencli' });
    const snapshot = await catalog.refresh();

    expect(snapshot.ok).toBe(false);
    expect(snapshot.problems.join('\n')).toContain('执行缝');
  });
});