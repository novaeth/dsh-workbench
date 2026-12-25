import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdapterSet } from '@dsh-workbench/adapters-default';
import type { Need, UnitManifest } from '@dsh-workbench/shared';
import type { UnitCapability } from '@dsh-workbench/shared/host';
import { createSeam } from '@dsh-workbench/shared/host';
import { createFakeShell, extensionNeedOf } from '@dsh-workbench/shared/testing';
import { createMarketService } from '../model/market-routes/market';

const homes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function homeWithCli(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-market-adapter-seam-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'workbench', 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '2.2.0' }), 'utf8');
  return home;
}

function unit(id: string): UnitManifest {
  return {
    id,
    titleKey: `${id}.mine`,
    card: { order: 10 },
    tools: [],
    host: { inject: [] },
    needs: [
      extensionNeedOf('demo', {
        commands: ['x'],
        sources: [{ kind: 'npm', package: 'opencli-plugin-demo' }],
      }),
    ],
  };
}

describe('AdapterSet · 多模块共享一份 2.2 扩展', () => {
  it('★ 第一个模块放手不断言删除，最后一个放手才删站点与包', async () => {
    const home = homeWithCli();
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
    fs.writeFileSync(path.join(packageDir, 'x.js'), 'x', 'utf8');
    const site = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
    fs.mkdirSync(path.dirname(site), { recursive: true });
    fs.symlinkSync(packageDir, site, 'dir');

    const manifests = [unit('issues'), unit('builds')];
    const fake = createFakeShell((call) =>
      call.command.endsWith(' list --catalog -f json')
        ? { stdout: JSON.stringify([{ site: 'demo', name: 'x' }]) }
        : {},
    );
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-market-adapter-seam' });
    const set = createAdapterSet({ get: () => undefined } as never, { seam });
    const supply = { ...set.supply, ...set.modules, env: set.supply, modules: set.modules };
    const runtimeCommands = { 'fake-runtime': 'opencli' };
    const released = new Set<string>();
    const probe = async (
      unitId: string,
      options?: { readonly force?: boolean | undefined; readonly needs?: readonly Need[] | undefined },
    ): Promise<UnitCapability> => {
      const manifest = manifests.find((one) => one.id === unitId);
      if (manifest === undefined) throw new Error(`unknown unit: ${unitId}`);
      const [capability] = await set.probe.probeUnits({
        seam,
        runtimeCommands,
        units: [{ unit: manifest.id, needs: options?.needs ?? manifest.needs ?? [] }],
        ...(options?.force === undefined ? {} : { force: options.force }),
      });
      if (capability === undefined) throw new Error(`probe failed: ${unitId}`);
      return capability;
    };
    const market = createMarketService({
      command: 'opencli',
      manifests,
      probe,
      seam,
      supply,
      references: () => ({ trustworthy: true, unreadable: [] }),
      isReleased: (id) => released.has(id),
      onUninstalled: (id) => released.add(id),
    });

    const first = await market.uninstall('issues');
    expect(first.keptFor).toContain('builds');
    expect(fs.existsSync(site)).toBe(true);
    expect(fs.existsSync(packageDir)).toBe(true);

    const second = await market.uninstall('builds');
    expect(second.keptFor).toEqual([]);
    expect(fs.existsSync(site)).toBe(false);
    expect(fs.existsSync(packageDir)).toBe(false);
  });
});
