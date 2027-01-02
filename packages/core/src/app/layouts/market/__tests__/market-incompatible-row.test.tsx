import { translateStubOf } from '@dsh-workbench/shared/testing';
import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { dictionaries } from '@dsh-workbench/shared';
import type { MarketRow } from '../market-rows/market-row-types';
import { MarketLineStatus } from '../market-sections/market-line-status';
import { rowOf } from './row-fixture';

const t = translateStubOf(dictionaries.zh);

const ROW: MarketRow = rowOf({
  id: 'coding-missions',
  titleKey: 'coding.missions',
  state: 'blocked',
  level: 'unusable',
  canUninstall: true,
  rowHint: {
    key: 'panels.market.dshIncompatibleHost',
    params: { host: 'DeepSeek Harness' },
  },
  hint: {
    key: 'panels.market.dshIncompatibleWaiting',
    params: { host: 'DeepSeek Harness' },
    detailOnly: true,
  },
  note: {
    key: 'panels.market.dshIncompatibleNote',
    params: {
      pkg: '@dsh-workbench/module-coding-missions',
      host: 'DeepSeek Harness',
      runtime: '0.3.0-rc.1',
      requirements: '@deepseek-ai/dsh-client-ui-primitives ^0.2.1-rc.2',
    },
    tone: 'alert',
    detailOnly: true,
  },
});

describe('市场行：dsh 拒载的文案', () => {
  it('★ 状态是「不兼容」，副标题写明与当前宿主不兼容，完整内容进详情', () => {
    const html = renderToStaticMarkup(h(MarketLineStatus, { t, row: ROW, quiet: false }));

    expect(html).toContain('不兼容');
    expect(html).toContain('与当前 DeepSeek Harness 版本不兼容');
    expect(html).not.toContain('兼容的新版本发布后');
    expect(html).not.toContain('@dsh-workbench/module-coding-missions');
    expect(html).not.toContain('不会加载它');
  });

  it('普通副注照旧显示', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, {
        t,
        row: {
          ...ROW,
          rowHint: undefined,
          hint: { key: 'panels.market.uncheckedHint' },
          note: { key: 'panels.market.moduleRefused', params: {} },
        },
        quiet: false,
      }),
    );

    expect(html).toContain(t('panels.market.uncheckedHint'));
    expect(html).toContain(t('panels.market.moduleRefused'));
  });
});
