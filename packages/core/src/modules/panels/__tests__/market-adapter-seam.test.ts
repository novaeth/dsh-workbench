import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { UnitCapability } from '@dsh-workbench/shared/host-internal/base';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeShell, extensionNeedOf, fakeAdapterSet } from '@dsh-workbench/shared/testing';
import { createMarketService as createMarketServiceOf } from '../model/market-routes/market';

const homes: string[] = [];
const createMarketService = (
  options: Omit<Parameters<typeof createMarketServiceOf>[0], 'readPrereleaseChannels'> & {
    readPrereleaseChannels?: Parameters<typeof createMarketServiceOf>[0]['readPrereleaseChannels'];
  },
) =>
  createMarketServiceOf({ ...options, readPrereleaseChannels: options.readPrereleaseChannels ?? (() => []) });


afterEach(() => {
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function tempHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-market-adapter-seam-'));
  homes.push(home);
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

describe('市场 · 多模块共享一份扩展', () => {
  it('★ 第一个模块放手不断言删除，最后一个放手才删站点与包', async () => {
    const home = tempHome();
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
    const fake = createFakeShell(() => ({}));
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-market-adapter-seam' });
    const set = fakeAdapterSet({
      supply: {
        env: {
          resolvePluginSource: (_source, _env, options) => {
            if (options?.mode !== 'remove') return { ok: false, problem: 'not-declared' };
            return {
              ok: true,
              line: 'remove demo',
              steps: [
                { kind: 'remove', path: site },
                { kind: 'remove', path: packageDir },
              ],
            };
          },
        },
      },
    });
    const supply: SupplyPort = set.supply;
    const released = new Set<string>();
    const probe = async (unitId: string): Promise<UnitCapability> => ({
      unit: unitId,
      status: 'ok',
      needs: [
        {
          id: 'extension:demo',
          kind: 'extension',
          name: 'demo',
          status: 'ok',
          detail: '假探测',
        },
      ],
    });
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
