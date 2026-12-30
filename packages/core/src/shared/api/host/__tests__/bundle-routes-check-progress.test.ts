import { describe, expect, it } from 'vitest';
import type { ProfileModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import { createMarketJournal } from '../market/market-journal';
import { moduleVersionsHandler as moduleVersionsHandlerOf } from '../release/bundle-routes';

const moduleVersionsHandler = (
  ...args: [
    Parameters<typeof moduleVersionsHandlerOf>[0],
    Parameters<typeof moduleVersionsHandlerOf>[1],
    Parameters<typeof moduleVersionsHandlerOf>[3]?,
    Parameters<typeof moduleVersionsHandlerOf>[4]?,
    Parameters<typeof moduleVersionsHandlerOf>[2]?,
    Parameters<typeof moduleVersionsHandlerOf>[5]?,
    Parameters<typeof moduleVersionsHandlerOf>[6]?,
  ]
) =>
  moduleVersionsHandlerOf(
    args[0],
    args[1],
    args[4] ?? (() => []),
    args[2],
    args[3],
    args[5],
    args[6],
  );

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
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

function fakeContext(input: {
  readonly found: readonly ProfileModule[];
  readonly latestVersion: (options: { readonly name: string; readonly registry: string }) => Promise<string | undefined>;
}): DshHostContext {
  const manager = {
    registries: async () => ({ registry: null, fallbackRegistries: [], resolved: 'https://registry.example/' }),
  };
  const modules = {
    profileDirOf: () => null,
    installedRoster: () => ({
      manifest: undefined,
      unreadable: () => [],
      modules: () => input.found,
      packageOf: () => ({ declaration: undefined, corePeer: undefined, profilePackage: undefined, module: { kind: 'unknown', pkg: '' } }),
      declaresPackage: () => false,
      gaps: () => undefined,
      pluginCommands: () => new Map(),
      incompatibleOf: () => undefined,
      compatibility: {},
    }),
    readBundleManager: () => manager,
    isNewerVersion,
    registryDeclarationOf: async () => undefined,
  };
  const supply = {
    env: { latestVersion: input.latestVersion, versionManifestOf: async () => undefined },
    modules,
  };
  const adapters = { supply };
  return { get: (name: string) => (name === WORKBENCH_ADAPTERS ? adapters : undefined) } as unknown as DshHostContext;
}

const seam = {} as Seam;

const ROWS: readonly ProfileModule[] = [
  { pkg: '@a/local', unit: 'local', version: '1.0.0', local: true },
  { pkg: '@a/git', unit: 'git', version: '1.0.0', fromRegistry: false },
  { pkg: '@a/one', unit: 'one', version: '1.0.0', registry: 'https://a.example/' },
  { pkg: '@a/two', unit: 'two', version: '1.0.0', registry: 'https://b.example/' },
];

describe('检查更新的逐模块进度', () => {
  it('★ 本地 / 非 registry 的行不算进总数，只报可探源的 N/N', async () => {
    const journal = createMarketJournal();
    const gates = new Map<string, Deferred<string | undefined>>();
    const seen: { done: number; total: number }[] = [];
    journal.store.subscribe(() => {
      const progress = journal.query.journalSnapshot(1).reads[0]?.progress;
      if (progress !== undefined) seen.push({ done: progress.done, total: progress.total });
    });
    const ctx = fakeContext({
      found: ROWS,
      latestVersion: (options) => {
        const gate = deferred<string | undefined>();
        gates.set(options.name, gate);
        return gate.promise;
      },
    });

    const answer = moduleVersionsHandler(
      ctx,
      seam,
      undefined,
      undefined,
      undefined,
      undefined,
      journal.reads,
    )(new URLSearchParams());

    await flush();
    expect([...gates.keys()].sort()).toEqual(['@a/one', '@a/two']);
    expect(seen[seen.length - 1]).toEqual({ done: 0, total: 2 });

    gates.get('@a/one')?.resolve('1.1.0');
    await flush();
    expect(seen[seen.length - 1]).toEqual({ done: 1, total: 2 });

    gates.get('@a/two')?.resolve(undefined);
    await answer;

    expect(seen).toEqual([
      { done: 0, total: 2 },
      { done: 1, total: 2 },
      { done: 2, total: 2 },
      { done: 2, total: 2 },
    ]);
    const read = journal.query.journalSnapshot(1).reads[0];
    expect(read).toMatchObject({ purpose: 'check', scope: { mode: 'all' }, status: 'completed', outcome: 'unchecked' });
    expect(read?.progress).toMatchObject({ done: 2, total: 2 });
  });

  it('★ 全部要探源的行：从 0/N 起报，一路到 N/N', async () => {
    const journal = createMarketJournal();
    const gates = new Map<string, Deferred<string | undefined>>();
    const seen: { done: number; total: number }[] = [];
    journal.store.subscribe(() => {
      const progress = journal.query.journalSnapshot(1).reads[0]?.progress;
      if (progress !== undefined) seen.push({ done: progress.done, total: progress.total });
    });
    const ctx = fakeContext({
      found: [ROWS[2] as ProfileModule, ROWS[3] as ProfileModule],
      latestVersion: (options) => {
        const gate = deferred<string | undefined>();
        gates.set(options.name, gate);
        return gate.promise;
      },
    });

    const answer = moduleVersionsHandler(
      ctx,
      seam,
      undefined,
      undefined,
      undefined,
      undefined,
      journal.reads,
    )(new URLSearchParams());

    await flush();
    gates.get('@a/one')?.resolve('1.1.0');
    await flush();
    gates.get('@a/two')?.resolve('1.1.0');
    await answer;

    expect(seen).toEqual([
      { done: 0, total: 2 },
      { done: 1, total: 2 },
      { done: 2, total: 2 },
      { done: 2, total: 2 },
    ]);
  });

  it('★ 探源抛错 → 这次读标 failed/probe-error，错原样抛出去', async () => {
    const journal = createMarketJournal();
    const ctx = fakeContext({
      found: ROWS,
      latestVersion: async () => {
        throw new Error('probe-boom');
      },
    });

    await expect(
      moduleVersionsHandler(ctx, seam, undefined, undefined, undefined, undefined, journal.reads)(new URLSearchParams()),
    ).rejects.toThrow('probe-boom');

    expect(journal.query.journalSnapshot(1).reads[0]).toMatchObject({
      purpose: 'check',
      status: 'failed',
      reason: 'probe-error',
    });
  });

  it('★ check=0：一个源都不探，也不建读', async () => {
    const journal = createMarketJournal();
    let probed = 0;
    const ctx = fakeContext({
      found: ROWS,
      latestVersion: async () => {
        probed += 1;
        return undefined;
      },
    });

    const answer = (await moduleVersionsHandler(
      ctx,
      seam,
      undefined,
      undefined,
      undefined,
      undefined,
      journal.reads,
    )(new URLSearchParams({ check: '0' }))) as { readonly modules: readonly unknown[] };

    expect(answer.modules).toHaveLength(4);
    expect(probed).toBe(0);
    expect(journal.query.journalSnapshot(1).reads).toEqual([]);
  });

  it('★ journal 是晚绑定的读口：路由建好之后才提供也能记上进度', async () => {
    const journal = createMarketJournal();
    const holder: { reads?: ReturnType<typeof createMarketJournal>['reads'] } = {};
    const ctx = fakeContext({
      found: ROWS,
      latestVersion: async () => undefined,
    });
    const handler = moduleVersionsHandler(ctx, seam, undefined, undefined, undefined, undefined, () => holder.reads);
    holder.reads = journal.reads;

    await handler(new URLSearchParams());

    expect(journal.query.journalSnapshot(1).reads[0]).toMatchObject({
      purpose: 'check',
      progress: { done: 2, total: 2 },
    });
  });

  it('没有 journal 时照旧：探源完成但没有读', async () => {
    let probed = 0;
    const ctx = fakeContext({
      found: ROWS,
      latestVersion: async () => {
        probed += 1;
        return undefined;
      },
    });

    const answer = (await moduleVersionsHandler(ctx, seam)(new URLSearchParams())) as {
      readonly modules: readonly unknown[];
    };

    expect(answer.modules).toHaveLength(4);
    expect(probed).toBe(2);
  });
});
