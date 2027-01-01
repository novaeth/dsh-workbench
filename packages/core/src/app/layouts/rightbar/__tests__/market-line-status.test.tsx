import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import { MarketLineStatus } from '../../market/market-sections/market-line-status';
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
  id: 'fixture',
  titleKey: 'fixture.title',
  state: 'unknown',
  canUninstall: true,
});

describe('市场行：状态行', () => {
  it('★ unconfirmed + unknown 只留一句状态词', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, { t, row: { ...ROW, state: 'unknown' }, quiet: false, terminal: 'unconfirmed' }),
    );

    expect(html.match(/状态未知/g)?.length).toBe(1);
  });

  it('★ unknown + unknown 也只剩一句状态词', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, { t, row: { ...ROW, state: 'unknown' }, quiet: false, terminal: 'unknown' }),
    );

    expect(html.match(/状态未知/g)?.length).toBe(1);
  });

  it('★ 未生效和重启后生效是两句话，不误去重', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, { t, row: { ...ROW, state: 'inactive' }, quiet: false, terminal: 'restart-required' }),
    );

    expect(html).toContain(t('panels.market.notActive'));
    expect(html).toContain(t('panels.market.terminalRestart'));
  });

  it('★ 其他终态原因照旧显示', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, { t, row: { ...ROW, state: 'installed' }, quiet: false, terminal: 'probe-timeout' }),
    );

    expect(html).toContain(t('panels.market.installed'));
    expect(html).toContain(t('panels.market.terminalTimeout'));
  });

  it('★ 工作台更新中且没有备注时不渲染空状态行，避免步骤出现时再挪一次', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, {
        t,
        row: { ...ROW, id: 'workbench:self', titleKey: 'panels.market.workbenchName', kind: 'workbench', state: 'outdated' },
        quiet: false,
        running: true,
      }),
    );

    expect(html).toBe('');
  });

  it('★ 工作台更新中仍保留备注那一句', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, {
        t,
        row: {
          ...ROW,
          id: 'workbench:self',
          titleKey: 'panels.market.workbenchName',
          kind: 'workbench',
          state: 'outdated',
          note: { key: 'panels.market.selfUpdatePendingRestart', params: { host: 'dsh' }, tone: 'plain' },
        },
        quiet: false,
        running: true,
      }),
    );

    expect(html).toContain('新版本已就绪，重启 dsh 后生效。');
  });

});
