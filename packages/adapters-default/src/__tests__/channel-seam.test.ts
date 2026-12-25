import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSeam } from '@dsh-workbench/shared/host';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createAdapterSet } from '../index.js';

const homes: string[] = [];

const COOKIE = {
  origin: 'https://x.example.com',
  request: { method: 'GET' as const, path: '/api/balance' },
  response: { kind: 'json' as const, path: 'data' },
};

function homeWithCli(version: string): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-channel-seam-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'workbench', 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }), 'utf8');
  return home;
}

function setWith(plan: Parameters<typeof createFakeShell>[0]) {
  const fake = createFakeShell(plan);
  const set = createAdapterSet({ get: () => undefined } as never, {
    seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-channel-seam' }),
  });
  return { set, fake };
}

function replyOf(): { stdout: string } {
  return { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: { balance: 3 } } } }) };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

describe('AdapterSet · 公共通道两代 CLI', () => {
  it('★ 2.2.x：通道落成用户 adapter 站点，不跑 plugin 命令', async () => {
    const home = homeWithCli('2.2.0');
    const { set, fake } = setWith([replyOf()]);

    const result = await set.data.request(COOKIE);

    expect(result).toEqual({ ok: true, data: { balance: 3 } });
    const site = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'workbench');
    expect(fs.readdirSync(site).sort()).toEqual([
      'core.js',
      'fetch.js',
      'opencli-plugin.json',
      'package.json',
      'send.js',
    ]);
    expect(fake.commands()).toHaveLength(1);
    expect(fake.commands()[0]).toContain("'workbench' 'fetch'");
    expect(fake.commands().join(' ')).not.toContain('plugin ');
  });

  it('2.1.x：通道仍按旧插件模型安装', async () => {
    const home = homeWithCli('2.1.0');
    const { set, fake } = setWith([{ stdout: '' }, { stdout: '' }, replyOf()]);

    const result = await set.data.request(COOKIE);

    expect(result).toEqual({ ok: true, data: { balance: 3 } });
    expect(fake.commands()[0]).toContain('plugin uninstall');
    expect(fake.commands()[1]).toContain('plugin install');
    expect(fake.commands()[2]).toContain("'workbench' 'fetch'");
    expect(
      fs.existsSync(
        path.join(home, 'workbench', 'opencli', 'plugins-npm', 'plugins', 'opencli-plugin-workbench', 'core.js'),
      ),
    ).toBe(true);
  });
});
