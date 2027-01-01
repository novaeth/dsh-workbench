import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ApiError, Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { ActivityEntry, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ClientFacts } from '../../market/market-rows/market-display';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';
import { snapshotNoticeCardOf, snapshotReadCardOf } from '../../market/failure/market-problem-card';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import type { MarketAct } from '../../market/market-state/market-act';
import { MarketBody } from '../../market/market-detail/market-body';
import { bodyOf } from './market-view-fixture';
import { rowOf } from '../../market/__tests__/row-fixture';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll(`{${name}}`, String(params[name])),
    text,
  );
};

const ROW: MarketRow = rowOf({
  id: 'a',
  titleKey: 'unit.a',
  state: 'unchecked',
  canInstall: false,
  canUpdate: false,
  canUninstall: false,
});

const working: ActivityEntry = {
  requestId: 'r1',
  target: 'unit:a',
  kind: 'installing',
  status: 'working',
  landing: 'roster',
  startedAt: 0,
};

const NETWORK: ApiError = { code: 'network', message: 'Failed to fetch' };

const failedClient = (error: ApiError): ClientFacts => ({
  clientSessionStartedAt: 0,
  snapshotError: error,
});

const withWorking = (): MarketSnapshot => ({ ...emptyMarketSnapshot(), activity: [working] });

const act: MarketAct = Object.assign(async () => undefined, { many: async () => undefined });

const SELF: MarketRow = rowOf({
  id: 'workbench:self',
  titleKey: 'panels.market.selfRow',
  kind: 'workbench',
  state: 'installed',
  canInstall: false,
  canUpdate: false,
  canUninstall: false,
});

function bodyHtml(
  card: ReturnType<typeof snapshotNoticeCardOf> | undefined,
  self: MarketRow | null = SELF,
): string {
  const display = deriveMarketDisplay({ snapshot: withWorking(), facts: failedClient(NETWORK), rows: [ROW] });
  return renderToStaticMarkup(
    h(MarketBody, bodyOf({
      t,
      self: self ?? undefined,
      shown: [ROW],
      display,
      pluginList: [],
      installedList: [],
      unreadable: [],
      pending: null,
      failed: null,
      notice: null,
      noticeCard: card,
      onSnapshotRetry: () => undefined,
      snapshotRetrying: false,
      act,
      onConfirming: () => undefined,
      setDefault: async () => undefined,
      boardBusy: false,
      checks: { modules: null, plugins: null },
      onRecheck: () => undefined,
      rechecking: false,
      onOpenDetail: () => undefined,
    })),
  );
}

function noticeOf(error: ApiError): ReturnType<typeof deriveMarketDisplay>['notice'] {
  return deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: failedClient(error) }).notice;
}

describe('市场快照读失败', () => {
  it('★ 把失败的读法与原始错误一起带出来', () => {
    expect(noticeOf(NETWORK)).toEqual({
      kind: 'snapshot-error',
      reason: 'network',
      error: NETWORK,
      action: 'retry',
    });
    expect(noticeOf({ code: 'timeout', message: 'aborted' })).toMatchObject({ reason: 'timeout' });
    expect(noticeOf({ code: 'http', message: '宿主返回 HTTP 500' })).toMatchObject({ reason: 'http' });
  });

  it('★ 宿主自己回的错误码也算「回了错误」，不算连不上', () => {
    expect(noticeOf({ code: 'journal-locked', message: 'x' })).toMatchObject({ reason: 'http' });
  });

  it('★ 日志损坏优先于读失败', () => {
    const snapshot = { ...emptyMarketSnapshot(), journalError: 'damaged' };
    expect(deriveMarketDisplay({ snapshot: snapshot, facts: failedClient(NETWORK) }).notice?.kind).toBe('journal-error');
  });

  it('★ 读成功时不挂这张卡', () => {
    const display = deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: { clientSessionStartedAt: 0 } });
    expect(snapshotNoticeCardOf(t, display)).toBeUndefined();
  });
});

describe('快照读失败卡', () => {
  it('★ 卡上说的是「读不到工作台数据」，错误原文进可展开的详情', () => {
    const card = snapshotReadCardOf(t, { reason: 'network', busy: false, error: NETWORK });

    expect(card.title).toBe('无法读取工作台数据');
    expect(card.fact).toBe('看板可能不是最新的。请重试；仍然失败时，把详情复制给 agent。');
    expect(card.output.split('\n')).toEqual(['连不上工作台', 'Failed to fetch']);
    expect(card.outputLabel).toBe('查看详情');
    expect(card.hideOutputLabel).toBe('收起详情');
    expect(card.actionLabel).toBe('重试');
    expect(card.fixLabel).toBe('复制给 agent');
    expect(card.fix).toContain('连不上工作台：Failed to fetch');
  });

  it('★ 超时与回了错误各有自己的第一行', () => {
    const timeout = snapshotReadCardOf(t, { reason: 'timeout', busy: false, error: { code: 'timeout', message: 'aborted' } });
    expect(timeout.output.split('\n')[0]).toBe('工作台无响应');

    const http = snapshotReadCardOf(t, { reason: 'http', busy: false, error: { code: 'http', message: '宿主返回 HTTP 500' } });
    expect(http.output.split('\n')[0]).toBe('工作台返回错误');
  });

  it('★ 错误里更细的现场与提示也进详情，空行不留', () => {
    const card = snapshotReadCardOf(t, {
      reason: 'network',
      busy: false,
      error: { code: 'network', message: 'Failed to fetch', detail: 'ECONNREFUSED 127.0.0.1:3081', hint: '启动工作台后重试' },
    });

    expect(card.output.split('\n')).toEqual([
      '连不上工作台',
      'Failed to fetch',
      'ECONNREFUSED 127.0.0.1:3081',
      '启动工作台后重试',
    ]);

    const bare = snapshotReadCardOf(t, { reason: 'network', busy: false, error: NETWORK });
    expect(bare.output.split('\n').filter((line) => line === '')).toEqual([]);
  });

  it('★ 只有看板确实还有进行中的行，才说操作未确认', () => {
    const idle = deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: failedClient(NETWORK), rows: [ROW] });
    expect(snapshotNoticeCardOf(t, idle)?.fact).toBe('看板可能不是最新的。请重试；仍然失败时，把详情复制给 agent。');

    const busy = deriveMarketDisplay({ snapshot: withWorking(), facts: failedClient(NETWORK), rows: [ROW] });
    expect(snapshotNoticeCardOf(t, busy)?.fact).toBe(
      '看板可能不是最新的，进行中的操作未确认。请重试；仍然失败时，把详情复制给 agent。',
    );
  });
});

describe('读失败卡画在市场页上', () => {
  it('★ 卡挂在工作台那一行里，跟模块行的失败卡同一套位子', () => {
    const display = deriveMarketDisplay({ snapshot: withWorking(), facts: failedClient(NETWORK), rows: [ROW] });
    const html = bodyHtml(snapshotNoticeCardOf(t, display));

    const firstRow = html.indexOf('<li class="_marketRow');
    const firstRowEnd = html.indexOf('</li>', firstRow);
    expect(firstRow).toBeGreaterThan(-1);
    expect(html.slice(firstRow, firstRowEnd)).toContain('无法读取工作台数据');
    expect(html.slice(firstRow, firstRowEnd)).toContain('看板可能不是最新的，进行中的操作未确认。');
    expect(html.indexOf('无法读取工作台数据')).toBeLessThan(html.indexOf('已安装模块'));
  });

  it('★ 没有工作台那一行时，卡退回失败位独立显示', () => {
    const display = deriveMarketDisplay({ snapshot: withWorking(), facts: failedClient(NETWORK), rows: [ROW] });
    const html = bodyHtml(snapshotNoticeCardOf(t, display), null);

    const before = html.slice(0, html.indexOf('无法读取工作台数据'));
    expect(html).toContain('无法读取工作台数据');
    const openLi = before.lastIndexOf('<li');
    expect(openLi === -1 || before.lastIndexOf('</li>') > openLi).toBe(true);
  });

  it('★ 读成功时市场页上不出现这张卡', () => {
    const html = bodyHtml(undefined);

    expect(html).not.toContain('无法读取工作台数据');
    expect(html).not.toContain('看板可能不是最新的');
  });
});
