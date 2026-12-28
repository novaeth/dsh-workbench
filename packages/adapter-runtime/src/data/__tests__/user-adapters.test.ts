import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installedUserAdapterSites } from '../user-adapters.js';

const homes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function fakeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'wb-adapters-'));
  homes.push(home);
  vi.stubEnv('DSH_WORKBENCH_HOME', '');
  vi.stubEnv('DSH_HOME', home);
  return home;
}

describe('installedUserAdapterSites', () => {
  it('读用户 site 目录：manifest name / version、命令过滤与排序', () => {
    const home = fakeHome();
    const sitesDir = join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis');
    const demoDir = join(sitesDir, 'demo');
    mkdirSync(demoDir, { recursive: true });
    writeFileSync(
      join(demoDir, 'opencli-plugin.json'),
      JSON.stringify({ name: 'demo', version: '1.2.3' }),
      'utf8',
    );
    for (const file of ['b.js', 'a.js', 'index.js', '_private.js', 'types.d.js', 'gone.test.js']) {
      writeFileSync(join(demoDir, file), '', 'utf8');
    }
    mkdirSync(join(sitesDir, '.hidden'), { recursive: true });
    writeFileSync(join(sitesDir, 'plain.txt'), '', 'utf8');
    expect(installedUserAdapterSites()).toEqual([
      { name: 'demo', version: '1.2.3', dir: demoDir, commands: ['a', 'b'] },
    ]);
  });
});
