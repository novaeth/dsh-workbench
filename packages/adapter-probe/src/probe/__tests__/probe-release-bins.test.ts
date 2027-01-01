import { beforeEach, describe, expect, it } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import type { BinNeed } from '@dsh-workbench/shared/host-internal/unit';
import { createReleaseBinCache, type ReleaseBinCache } from '../probe-release-bins';

function ghNeed(repo = 'cli/cli'): BinNeed {
  return binNeedOf('gh', {
    install: {
      kind: 'release',
      repo,
      version: '2.106.0',
      assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
      bin: 'bin/gh',
    },
  });
}

function fetcher(handler: (url: string, headers: Record<string, string>) => Response): typeof fetch & {
  calls: { url: string; headers: Record<string, string> }[];
} {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, headers });
    return handler(url, headers);
  }) as typeof fetch & { calls: typeof calls };
  impl.calls = calls;
  return impl;
}

const ok = (version: string): Response =>
  new Response(JSON.stringify({ tag_name: `v${version}` }), { status: 200 });

let cache: ReleaseBinCache;

beforeEach(() => {
  cache = createReleaseBinCache();
});

describe('releaseLatestOf：问远端最新版本', () => {
  it('★ 同一个仓只问一次，版本号去掉前导 v', async () => {
    const fetchImpl = fetcher(() => ok('2.107.0'));

    const found = await cache.releaseLatestOf({ needs: [ghNeed(), ghNeed()], fetchImpl });

    expect(found.get('cli/cli')).toBe('2.107.0');
    expect(fetchImpl.calls).toHaveLength(1);
    expect(fetchImpl.calls[0]?.url).toBe('https://api.github.com/repos/cli/cli/releases/latest');
  });

  it('★ 有 token 就带上 Bearer；没有就不带', async () => {
    const withToken = fetcher(() => ok('2.107.0'));
    await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: withToken, env: { GH_TOKEN: 't0ken' } });
    expect(withToken.calls[0]?.headers.authorization).toBe('Bearer t0ken');

    cache = createReleaseBinCache();
    const noToken = fetcher(() => ok('2.107.0'));
    await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: noToken, env: {} });
    expect(noToken.calls[0]?.headers.authorization).toBeUndefined();
  });

  it('★ 限流 / 没网 / 形状不对 → 查不到就查不到，不抛也不编一个版本', async () => {
    const rateLimited = fetcher(() => new Response('{}', { status: 403 }));
    expect((await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: rateLimited })).size).toBe(0);

    cache = createReleaseBinCache();
    const broken = fetcher(() => new Response('{"nope":1}', { status: 200 }));
    expect((await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: broken })).size).toBe(0);

    cache = createReleaseBinCache();
    const offline = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    expect((await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: offline })).size).toBe(0);
  });

  it('★ 缓存：TTL 内不再问；force 就问；失败只缓存一小会儿', async () => {
    let hits = 0;
    const counting = fetcher(() => {
      hits += 1;
      return ok('2.107.0');
    });
    const clock = { at: 1_000 };

    await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: counting, ttlMs: 1_000, now: () => clock.at });
    clock.at = 1_500;
    await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: counting, ttlMs: 1_000, now: () => clock.at });
    expect(hits).toBe(1);

    clock.at = 3_000;
    await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: counting, ttlMs: 1_000, now: () => clock.at });
    expect(hits).toBe(2);

    await cache.releaseLatestOf({ needs: [ghNeed()], fetchImpl: counting, force: true, ttlMs: 1_000, now: () => clock.at });
    expect(hits).toBe(3);
  });

  it('不是 release 来源的 bin 一条都不问', async () => {
    const fetchImpl = fetcher(() => ok('9.9.9'));

    const found = await cache.releaseLatestOf({ needs: [binNeedOf('opencli')], fetchImpl });

    expect(found.size).toBe(0);
    expect(fetchImpl.calls).toHaveLength(0);
  });
});
