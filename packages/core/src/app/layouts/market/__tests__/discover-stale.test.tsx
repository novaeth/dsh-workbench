import { describe, expect, it } from 'vitest';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import { staleHintOf } from '../discover/DiscoverPanel';

const SOURCE = { id: 's1', label: '夹具市场', kind: 'git' as const, url: 'git@git.example:wb/market.git', writable: null };

function readyPayload(over: Partial<DiscoverPayload> = {}): DiscoverPayload {
  return { state: 'ready', sources: [SOURCE], selected: 's1', entries: [], fetchedAt: 1, ...over };
}

describe('发现页：有旧列表时刷新失败要算 stale', () => {
  it('★ 有旧 payload + 刷新失败 → 算 stale', () => {
    expect(staleHintOf({ payload: readyPayload(), loading: false, failure: '索引读失败', readFailed: null })).toBe(true);
  });

  it('刷新还在路上时先不冒充 stale（继续转圈）', () => {
    expect(staleHintOf({ payload: readyPayload(), loading: true, failure: 'x', readFailed: null })).toBe(false);
  });

  it('首次加载失败（还没有 payload）走现有失败态，不冒充 stale', () => {
    expect(staleHintOf({ payload: null, loading: false, failure: '索引读失败', readFailed: null })).toBe(false);
  });

  it('已经给清单失败卡时不重复出 stale', () => {
    expect(
      staleHintOf({ payload: readyPayload({ state: 'unreadable' }), loading: false, failure: 'x', readFailed: '读不了' }),
    ).toBe(false);
  });

  it('服务端已经说缓存旧了（payload.stale）照旧算 stale', () => {
    expect(staleHintOf({ payload: readyPayload({ stale: true }), loading: false, failure: null, readFailed: null })).toBe(
      true,
    );
  });
});
