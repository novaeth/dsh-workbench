import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EnvSupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { createWorkspaceStore } from '@dsh-workbench/shared/host-internal/runtime';
import { INSTALLED_PLUGINS_ROUTE } from '@/shared/api/installed-plugins';
import { createMarketJournal } from '@/shared/api/host/market/market-journal';
import { installedPlugins, pluginRoutes, type PluginCheckProgress } from '../model/publish/plugin-section';
import { createPluginLedger } from '../model/publish/plugin-ledger';

const HOME = '/tmp/wb-section-progress/workbench/opencli/home';
const REGISTRY = 'https://r.example/team/';
const ONE = 'opencli-plugin-one';
const TWO = 'opencli-plugin-two';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

interface Gate {
  readonly supply: Pick<EnvSupplyPort, 'probeRelease'>;
  readonly gates: Map<string, Deferred<undefined>>;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function gatedSupply(): Gate {
  const gates = new Map<string, Deferred<undefined>>();
  const supply = {
    probeRelease: (options: { readonly package: string }) => {
      const gate = deferred<undefined>();
      gates.set(options.package, gate);
      return gate.promise;
    },
  } as unknown as Pick<EnvSupplyPort, 'probeRelease'>;
  return { supply, gates };
}

const seam = {} as Seam;

let root = '';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-section-progress-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function rig() {
  return createPluginLedger({
    store: createWorkspaceStore({ root }),
    home: HOME,
    pluginFiles: { dir: path.join(root, 'plugins'), manifest: 'opencli-plugin.json' },
  });
}

function filled(ledger: ReturnType<typeof rig>): void {
  ledger.intend({ package: path.join(root, 'mine'), local: true });
  ledger.intend({ package: ONE, registry: REGISTRY });
  ledger.intend({ package: TWO, registry: REGISTRY });
}

describe('检查更新的逐插件进度', () => {
  it('★ installedPlugins 每完成一项报一次，本地那笔立即计完成', async () => {
    const ledger = rig();
    filled(ledger);
    const { supply, gates } = gatedSupply();
    const steps: PluginCheckProgress[] = [];

    const running = installedPlugins({
      ledger,
      seam,
      supply,
      onProgress: (progress) => steps.push(progress),
    });

    await flush();
    expect(steps).toEqual([]);
    expect([...gates.keys()].sort()).toEqual([ONE, TWO]);

    gates.get(ONE)?.resolve(undefined);
    await flush();
    expect(steps).toEqual([{ done: 1, total: 2, stage: 'check', part: 'plugins' }]);

    gates.get(TWO)?.resolve(undefined);
    await running;

    expect(steps.map((one) => one.done)).toEqual([1, 2]);
    expect(steps.every((one) => one.total === 2 && one.stage === 'check' && one.part === 'plugins')).toBe(true);
  });

  it('★ 路由包一层读：0/N → N/N，本地立即计入，收尾 completed/unchecked', async () => {
    const ledger = rig();
    filled(ledger);
    const { supply, gates } = gatedSupply();
    const journal = createMarketJournal();
    const seen: number[] = [];
    journal.store.subscribe(() => {
      const progress = journal.query.journalSnapshot(1).reads[0]?.progress;
      if (progress !== undefined) seen.push(progress.done);
    });
    const handler = pluginRoutes({ ledger, seam, supply, journal: journal.reads, readPrereleaseChannels: () => [] })[INSTALLED_PLUGINS_ROUTE];

    const answer = handler(new URLSearchParams());

    await flush();
    expect(journal.query.journalSnapshot(1).reads[0]).toMatchObject({
      purpose: 'check',
      scope: { mode: 'all' },
      status: 'running',
      progress: { kind: 'targets', done: 0, total: 2, stage: 'check', part: 'plugins' },
    });

    gates.get(ONE)?.resolve(undefined);
    await flush();
    expect(journal.query.journalSnapshot(1).reads[0]?.progress?.done).toBe(1);

    gates.get(TWO)?.resolve(undefined);
    await answer;

    expect(seen).toEqual([0, 1, 2, 2]);
    const read = journal.query.journalSnapshot(1).reads[0];
    expect(read).toMatchObject({ status: 'completed', outcome: 'unchecked' });
    expect(read?.progress).toMatchObject({ done: 2, total: 2 });
  });

  it('★ 探源抛错 → 这次读标 failed/probe-error，错原样抛出去', async () => {
    const ledger = rig();
    ledger.intend({ package: ONE, registry: REGISTRY });
    const supply = {
      probeRelease: async () => {
        throw new Error('probe-boom');
      },
    } as unknown as Pick<EnvSupplyPort, 'probeRelease'>;
    const journal = createMarketJournal();
    const handler = pluginRoutes({ ledger, seam, supply, journal: journal.reads, readPrereleaseChannels: () => [] })[INSTALLED_PLUGINS_ROUTE];

    await expect(Promise.resolve(handler(new URLSearchParams()))).rejects.toThrow('probe-boom');

    expect(journal.query.journalSnapshot(1).reads[0]).toMatchObject({
      purpose: 'check',
      status: 'failed',
      reason: 'probe-error',
    });
  });

  it('★ check=0：不建读', async () => {
    const ledger = rig();
    ledger.intend({ package: ONE, registry: REGISTRY });
    const supply = { probeRelease: async () => undefined } as unknown as Pick<EnvSupplyPort, 'probeRelease'>;
    const journal = createMarketJournal();
    const handler = pluginRoutes({ ledger, seam, supply, journal: journal.reads, readPrereleaseChannels: () => [] })[INSTALLED_PLUGINS_ROUTE];

    await handler(new URLSearchParams({ check: '0' }));

    expect(journal.query.journalSnapshot(1).reads).toEqual([]);
  });
});
