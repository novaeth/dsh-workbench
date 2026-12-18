import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zh, type Translate } from '@dsh-workbench/shared';
import type { DiscoverPayload } from '@/kernel/contract/market-index';
import { DiscoverStaleNotice, staleHintOf } from '../discover/DiscoverPanel';

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace('{' + name + '}', value);
  return text;
}) as unknown as Translate;

const SOURCE = { id: 's1', label: '夹具市场', kind: 'git' as const, url: 'git@git.example:wb/market.git', writable: null };

function readyPayload(over: Partial<DiscoverPayload> = {}): DiscoverPayload {
  return { state: 'ready', sources: [SOURCE], selected: 's1', entries: [], fetchedAt: 1, ...over };
}

describe('发现页：有旧列表时刷新失败要出 stale 提示（原本完全静默）', () => {
  it('★ stale 提示用已备好的文案，并带上详情', () => {
    const html = renderToStaticMarkup(h(DiscoverStaleNotice, { t, detail: 'ssh timeout' }));

    expect(html).toContain(zh['panels.discover.stale']);
    expect(html).toContain('ssh timeout');
  });

  it('没有详情就只出一句提示', () => {
    const html = renderToStaticMarkup(h(DiscoverStaleNotice, { t, detail: '' }));

    expect(html).toContain(zh['panels.discover.stale']);
    expect(html).not.toContain('ssh timeout');
  });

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
