import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdapterSet } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import { fakeAdapterSet } from '@dsh-workbench/shared/testing';
import { createMarketJournal } from '../market/market-journal';
import { moduleVersionFactsOf, resetRefusalLog } from '../release/module-version-facts';
import { UNIT_HEALTH_SERVICE } from '@/kernel/host/unit-health';

const temps: string[] = [];

afterEach(() => {
  resetRefusalLog();
  vi.unstubAllEnvs();
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const DECLARED = {
  apiVersion: 3,
  unit: 'mod',
  title: { zh: '模块', en: 'Module' },
  card: null,
  tools: [],
  host: { inject: [] },
};

function profileWith(options: {
  readonly dir?: string;
  readonly declared?: Record<string, unknown> | null;
  readonly version?: string;
  readonly core?: boolean;
} = {}): string {
  const dir = options.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'wb-facts-'));
  if (options.dir === undefined) temps.push(dir);
  const pkg = '@a/mod';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: 'p',
      dsh: { profile: { bundles: [...(options.core === true ? [PLUGIN_ID] : []), pkg] } },
      ...(options.core === true ? { dependencies: { [PLUGIN_ID]: '^0.1.18' } } : {}),
    }),
    'utf8',
  );
  const at = path.join(dir, 'node_modules', '@a', 'mod');
  fs.mkdirSync(at, { recursive: true });
  const declared = options.declared === undefined ? DECLARED : options.declared;
  fs.writeFileSync(
    path.join(at, 'package.json'),
    JSON.stringify({
      name: pkg,
      version: options.version ?? '0.1.2',
      ...(declared === null ? {} : { dsh: { workbench: declared } }),
    }),
    'utf8',
  );
  if (options.core === true) {
    const coreAt = path.join(dir, 'node_modules', PLUGIN_ID);
    fs.mkdirSync(coreAt, { recursive: true });
    fs.writeFileSync(
      path.join(coreAt, 'package.json'),
      JSON.stringify({ name: PLUGIN_ID, version: '0.1.18' }),
      'utf8',
    );
  }
  return dir;
}

function ctxOf(options: {
  readonly dir: string;
  readonly manager: unknown;
  readonly adapters?: AdapterSet | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
  readonly health?: unknown;
}): DshHostContext {
  const known: Record<string, unknown> = {
    pluginManager: options.manager,
    profileContext: { dir: options.dir },
  };
  if (options.adapters !== undefined) known['workbenchAdapters'] = options.adapters;
  if (options.health !== undefined) known[UNIT_HEALTH_SERVICE] = options.health;
  return {
    get: (key: string) => known[key],
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  } as unknown as DshHostContext;
}

function adaptersWith(over: Partial<AdapterSet['supply']['env']>): AdapterSet {
  const base = fakeAdapterSet();
  return fakeAdapterSet({ supply: { env: { ...base.supply.env, ...over } } });
}

const managerOf = (options: {
  readonly resolved?: string | undefined;
  readonly listVersions?:
    | ((name: string, options: { readonly registry?: string } | undefined) => Promise<unknown>)
    | undefined;
} = {}) => ({
  installBundle: async () => ({ application: 'applied', stage: 'install', changed: true, target: 'x' }),
  removeBundle: async () => ({ application: 'applied', stage: 'remove', changed: true, target: 'x' }),
  registries: async () => ({
    registry: null,
    fallbackRegistries: [],
    resolved: options.resolved ?? null,
  }),
  ...(options.listVersions === undefined ? {} : { listVersions: options.listVersions }),
});

const SEAM = {
  run: async () => ({ exitCode: 1, timedOut: false, aborted: false, stdout: '', stderr: '' }),
} as unknown as Seam;

describe('moduleVersionFactsOf：一次版本事实读取的领域推进', () => {
  it('正常路径：返回已装模块；check=false 不探源、不建读进度', async () => {
    const dir = profileWith();
    const calls: string[] = [];
    const adapters = adaptersWith({
      latestVersion: async (input) => {
        calls.push(input.name);
        return '0.2.0';
      },
    });
    const journal = createMarketJournal();
    const facts = await moduleVersionFactsOf({
      ctx: ctxOf({ dir, manager: managerOf({ resolved: 'https://registry.example/' }), adapters }),
      seam: SEAM,
      readPrereleaseChannels: () => [],
      journal: journal.reads,
      options: { force: false, check: false, scope: 'all' },
    });

    expect(facts.modules).toMatchObject([{ unit: 'mod', pkg: '@a/mod', installed: '0.1.2' }]);
    expect(calls).toEqual([]);
    expect(journal.query.journalSnapshot(1).reads).toEqual([]);
    expect(facts.selfUpdate).toBeUndefined();
  });

  it('options.force / check / scope 与预发布通道透传：探到新版就带 latest 和版本表', async () => {
    const dir = profileWith();
    const probes: Array<{ readonly force: boolean; readonly channels: readonly string[] }> = [];
    const listed: string[] = [];
    const adapters = adaptersWith({
      latestVersion: async (input) => {
        probes.push({ force: input.force === true, channels: input.prereleaseChannels ?? [] });
        return '0.2.0';
      },
    });
    const manager = managerOf({
      resolved: 'https://registry.example/',
      listVersions: async (name, options) => {
        const registry = options?.registry ?? '';
        listed.push(`${name}|${registry}`);
        return {
          status: 'listed',
          installed: '0.1.2',
          registry,
          attempts: [],
          omitted: 0,
          versions: [{ version: '0.2.0', tags: ['latest'], prerelease: false, bundle: true }],
        };
      },
    });
    const ctx = ctxOf({ dir, manager, adapters });

    const forced = await moduleVersionFactsOf({
      ctx,
      seam: SEAM,
      readPrereleaseChannels: () => ['rc'],
      options: { force: true, check: true, scope: 'all' },
    });
    const plain = await moduleVersionFactsOf({
      ctx,
      seam: SEAM,
      readPrereleaseChannels: () => [],
      options: { force: false, check: true, scope: 'all' },
    });

    expect(probes).toEqual([
      { force: true, channels: ['rc'] },
      { force: false, channels: [] },
    ]);
    expect(listed).toEqual(['@a/mod|https://registry.example/', '@a/mod|https://registry.example/']);
    expect(forced.modules[0]).toMatchObject({ unit: 'mod', latest: '0.2.0' });
    expect(plain.modules[0]).toMatchObject({ unit: 'mod', latest: '0.2.0' });
  });

  it('scope=workbench：模块列表为空，已装模块一条都不探', async () => {
    const dir = profileWith();
    const probed: string[] = [];
    const adapters = adaptersWith({
      latestVersion: async (input) => {
        probed.push(input.name);
        return '0.2.0';
      },
    });
    const facts = await moduleVersionFactsOf({
      ctx: ctxOf({ dir, manager: managerOf({ resolved: 'https://registry.example/' }), adapters }),
      seam: SEAM,
      readPrereleaseChannels: () => [],
      options: { force: false, check: true, scope: 'workbench' },
    });

    expect(facts.modules).toEqual([]);
    expect(probed).toEqual([]);
  });

  it('读进度：成功收尾标记完成；探源抛错时标失败并原样抛出', async () => {
    const dir = profileWith();
    const okJournal = createMarketJournal();
    const ok = await moduleVersionFactsOf({
      ctx: ctxOf({
        dir,
        manager: managerOf({ resolved: 'https://registry.example/' }),
        adapters: adaptersWith({ latestVersion: async () => '0.2.0' }),
      }),
      seam: SEAM,
      readPrereleaseChannels: () => [],
      journal: okJournal.reads,
      options: { force: false, check: true, scope: 'all' },
    });
    expect(ok.modules).toHaveLength(1);
    expect(okJournal.query.journalSnapshot(1).reads[0]).toMatchObject({
      purpose: 'check',
      status: 'completed',
      outcome: 'unchecked',
    });

    const badJournal = createMarketJournal();
    const badCtx = ctxOf({
      dir,
      manager: managerOf({ resolved: 'https://registry.example/' }),
      adapters: adaptersWith({
        latestVersion: async () => {
          throw new Error('probe-boom');
        },
      }),
    });
    await expect(
      moduleVersionFactsOf({
        ctx: badCtx,
        seam: SEAM,
        readPrereleaseChannels: () => [],
        journal: badJournal.reads,
        options: { force: false, check: true, scope: 'all' },
      }),
    ).rejects.toThrow('probe-boom');
    expect(badJournal.query.journalSnapshot(1).reads[0]).toMatchObject({
      purpose: 'check',
      status: 'failed',
      reason: 'probe-error',
    });
  });

  it('★ 工作台自身与模块并行探源：不等模块全部探完才开始', async () => {
    const dir = profileWith({ core: true });
    const started: string[] = [];
    const gates = new Map<string, (value: string | undefined) => void>();
    const adapters = adaptersWith({
      latestVersion: (input) => {
        started.push(input.name);
        return new Promise<string | undefined>((resolve) => {
          gates.set(input.name, resolve);
        });
      },
    });
    const answer = moduleVersionFactsOf({
      ctx: ctxOf({ dir, manager: managerOf({ resolved: 'https://registry.example/' }), adapters }),
      seam: SEAM,
      readPrereleaseChannels: () => [],
      options: { force: false, check: true, scope: 'all' },
    });
    for (let turn = 0; turn < 20 && gates.size < 2; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(started.sort()).toEqual(['@a/mod', PLUGIN_ID]);
    for (const release of gates.values()) release(undefined);
    const facts = await answer;

    expect(facts.workbench).toMatchObject({ pkg: PLUGIN_ID, installed: '0.1.18' });
    expect(facts.modules).toHaveLength(1);
  });

  it('selfUpdate 与迁移跟随字段进入返回', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-facts-home-'));
    temps.push(home);
    const dir = path.join(home, 'profiles', 'workbench');
    profileWith({ dir, core: true });
    const legacy = path.join(home, 'workbench', 'storages');
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(legacy, 'workspace.json'), JSON.stringify({ tables: { workspaces: {} } }), 'utf8');
    vi.stubEnv('DSH_WORKBENCH_HOME', '');
    const update = {
      state: 'failed' as const,
      from: '0.1.18',
      to: '0.1.19',
      version: '0.1.18',
      at: '2026-10-23T01:00:00.000Z',
    };

    const facts = await moduleVersionFactsOf({
      ctx: ctxOf({ dir, manager: managerOf() }),
      seam: undefined,
      readPrereleaseChannels: () => [],
      selfUpdate: () => update,
      options: { force: false, check: false, scope: 'all' },
    });

    expect(facts.selfUpdate).toEqual(update);
    expect(facts.workbench).toMatchObject({
      pkg: PLUGIN_ID,
      installed: '0.1.18',
      followUp: { id: 'data-root-migration', kind: 'data-migration', hard: false },
    });
  });

  it('拒因日志只在变化时 warn 一次', async () => {
    resetRefusalLog();
    const dir = profileWith({ declared: { ...DECLARED, apiVersion: undefined } });
    const warned: string[] = [];
    const ctx = ctxOf({
      dir,
      manager: managerOf(),
      logger: { warn: (message) => warned.push(message) },
    });
    const input = {
      ctx,
      seam: undefined,
      readPrereleaseChannels: () => [],
      options: { force: false, check: false, scope: 'all' as const },
    };

    const first = await moduleVersionFactsOf(input);
    const second = await moduleVersionFactsOf(input);

    expect(first.modules[0]?.refused?.join(' ')).toContain('apiVersion');
    expect(second.modules[0]?.refused?.join(' ')).toContain('apiVersion');
    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain('@a/mod');
  });

  it('★ 被拒事实从 unit-health 读（同一 unit 多条时取最新一条）', async () => {
    const dir = profileWith();
    const health = {
      refusals: () => [
        { unit: 'mod', reasons: ['旧拒因'] },
        { unit: 'mod', reasons: ['最后一条拒因'] },
      ],
    };
    const facts = await moduleVersionFactsOf({
      ctx: ctxOf({ dir, manager: managerOf(), health }),
      seam: undefined,
      readPrereleaseChannels: () => [],
      options: { force: false, check: false, scope: 'all' },
    });

    expect(facts.modules[0]?.refused).toEqual(['最后一条拒因']);
  });
});
