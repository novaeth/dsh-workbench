import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { InstalledRoster } from '@dsh-workbench/shared/host-internal/supply';
import type { InstalledPackageReader } from '@/shared/api/host/module/installed-package';
import type { GatePassStore } from '../model/diy/diy-gate';
import type { PluginLedger } from '../model/publish/plugin-ledger';
import type { PanelsService } from '../model/service';
import { assembleMarket } from '../model/market-wiring';
import { assembleDiy } from '../model/diy-wiring';
import { assembleTools } from '../model/tools-wiring';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  delete process.env.DSH_WORKBENCH_HOME;
});

function wiringInput() {
  const root = mkdtempSync(join(tmpdir(), 'wb-market-wiring-'));
  roots.push(root);
  process.env.DSH_WORKBENCH_HOME = root;
  const provided: string[] = [];
  const ctx = {
    get: () => undefined,
    provide: (key: string) => {
      provided.push(key);
      return () => {};
    },
    effect: () => () => {},
  } as unknown as DshHostContext;
  const supply = {
    env: {},
    modules: {
      createRegistryNotebook: () => undefined,
      isNewerVersion: () => false,
    },
  } as unknown as SupplyPort;
  const panels = { release: () => {}, accept: () => {}, isReleased: () => false } as unknown as PanelsService;
  const ledger = {
    home: root,
    list: () => [],
    all: () => [],
    read: () => undefined,
    held: () => false,
    heldAsPlugin: () => undefined,
  } as unknown as PluginLedger;
  const roster = {
    modules: () => [],
    gaps: () => [],
    packageOf: () => ({ module: { kind: 'unknown' }, profilePackage: undefined }),
  } as unknown as InstalledRoster;
  const installedPackages = {
    info: () => null,
    doc: async (_pkg: string, version: string, kind: 'readme' | 'changelog') => ({
      ok: false as const,
      kind,
      version,
      reason: 'missing' as const,
    }),
  } as unknown as InstalledPackageReader;
  const gates = {} as unknown as GatePassStore;
  return {
    provided,
    input: {
      ctx,
      moduleManifests: () => [],
      supply,
      panels,
      ledger,
      bundles: undefined,
      seam: undefined,
      git: async () => {
        throw new Error('market wiring must not run git eagerly');
      },
      profileDir: null,
      roster: () => roster,
      readPrereleaseChannels: () => [],
      reconcile: async () => ({ ok: true, reloaded: false, rows: [] }) as never,
      installedPackages,
      gates,
      inferredAuthor: async () => undefined,
    } as Parameters<typeof assembleMarket>[0],
  };
}

describe('assembleMarket', () => {
  it('用假 ctx 单独装配出路由、来源、索引与文档', () => {
    const { provided, input } = wiringInput();
    const market = assembleMarket(input);
    expect(Object.keys(market.routes)).toEqual([
      'panels/market-discover',
      'panels/market-doc',
      'panels/market-sources',
      'panels/market/snapshot',
      'panels/market/journal',
      'panels/market/action',
      'panels/market-installed',
    ]);
    for (const handler of Object.values(market.routes)) expect(typeof handler).toBe('function');
    expect(market.sources.read().sources).toEqual([]);
    expect(market.packuments).toBeDefined();
    expect(market.docs).toBeDefined();
    expect(market.discover).toBeDefined();
    expect(typeof market.snapshot.facts).toBe('function');
    expect(typeof market.publishPreflight).toBe('function');
    expect(provided).toEqual(['workbenchMarketJournal']);
  });

  it('工具面三件齐全，且不提前执行 git 或扫描磁盘', () => {
    const { input } = wiringInput();
    const market = assembleMarket(input);
    expect(Object.keys(market.tools)).toEqual(['market', 'marketSourceGateway', 'categories']);
    expect(typeof market.tools.market.list).toBe('function');
    expect(typeof market.tools.market.install).toBe('function');
    expect(typeof market.tools.marketSourceGateway.read).toBe('function');
    expect(typeof market.tools.marketSourceGateway.init).toBe('function');
    expect(typeof market.tools.marketSourceGateway.readOnly).toBe('function');
    expect(typeof market.tools.categories).toBe('function');
  });

  it('DIY 与工具装配各自返回可用产物', () => {
    const { input } = wiringInput();
    const market = assembleMarket(input);
    const diy = assembleDiy({
      ctx: input.ctx,
      manifests: () => [],
      ownedUnits: () => [],
      panels: input.panels,
    });
    expect(typeof diy.toolbox.deniedTools).toBe('function');
    expect(typeof diy.diyRuns.stepOf).toBe('function');
    expect(typeof diy.debug.live).toBe('function');
    expect(typeof diy.record.live).toBe('function');
    const register = assembleTools({
      ctx: input.ctx,
      manifests: () => [],
      profileDir: input.profileDir,
      toolbox: diy.toolbox,
      panels: input.panels,
      market: market.tools,
      debug: diy.debug,
      state: diy.diyState,
      readPrereleaseChannels: input.readPrereleaseChannels,
      installRuns: diy.installRuns,
      record: diy.record,
      diyRuns: diy.diyRuns,
      inferredAuthor: input.inferredAuthor,
    });
    expect(typeof register).toBe('function');
  });
});
