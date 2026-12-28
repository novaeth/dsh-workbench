import { describe, expect, it } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type { DiscoverPayload, MarketSourcesPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import { createDiscoverSession } from '../discover/discover-session';
import { ENTRY, SOURCE_A, discoverHarness } from './discover-session-harness';

function sourcePayload(
  selected: string | null,
  transports?: Readonly<Record<string, 'https' | 'ssh'>>,
): ApiResponse<MarketSourcesPayload> {
  return {
    ok: true,
    sources: [SOURCE_A],
    selected,
    ...(transports === undefined ? {} : { transports }),
  };
}

function payload(selected: string): ApiResponse<DiscoverPayload> {
  return {
    ok: true,
    state: 'ready',
    sources: [SOURCE_A],
    selected,
    entries: [ENTRY],
    fetchedAt: 1,
  };
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

describe('发现页成功建立来源快照：load 不改写已记住的传输偏好', () => {
  it('★ load 只更新来源与选中，上一次记住的 transports 原样保留', async () => {
    const h = discoverHarness({
      readSources: () => Promise.resolve(sourcePayload('a', { 'git.example': 'ssh' })),
      readDiscover: () => Promise.resolve(payload('a')),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();

    expect(session.snapshot().transports).toEqual({ 'git.example': 'ssh' });
    expect(session.snapshot().selected).toBe('a');
    expect(session.snapshot().sources).toEqual([SOURCE_A]);
  });

  it('来源读带回新偏好时覆盖同一主机，别的主机的偏好不丢', async () => {
    let reads = 0;
    const h = discoverHarness({
      readSources: () => {
        reads += 1;
        return Promise.resolve(
          reads === 1
            ? sourcePayload('a', { a: 'ssh', b: 'https' })
            : sourcePayload('a', { a: 'https' }),
        );
      },
      readDiscover: () => Promise.resolve(payload('a')),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();
    session.enableSource('a');
    await flush();

    expect(reads).toBe(2);
    expect(session.snapshot().transports).toEqual({ a: 'https', b: 'https' });
  });

  it('没有任何旧值时 transports 是空对象，来源照传', async () => {
    const h = discoverHarness({
      readSources: () => Promise.resolve(sourcePayload('a')),
      readDiscover: () => Promise.resolve(payload('a')),
    });
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flush();

    expect(session.snapshot().transports).toEqual({});
    expect(session.snapshot().sources).toEqual([SOURCE_A]);
  });
});
