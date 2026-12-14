import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketRow } from '../market-row-types';
import { MarketLineStatus } from '../market-line-status';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll(`{${name}}`, String(params[name])),
    text,
  );
};

const ROW: MarketRow = {
  id: 'coding-missions',
  titleKey: 'coding.missions',
  state: 'blocked',
  level: 'unusable',
  canInstall: false,
  canUpdate: false,
  canUninstall: true,
  hint: {
    key: 'panels.market.dshIncompatibleWaiting',
    params: { host: 'DeepSeek Harness' },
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
};

describe('市场行：dsh 拒载的文案', () => {
  it('★ 行上只留状态与短句，完整要求不在行上重复', () => {
    const html = renderToStaticMarkup(h(MarketLineStatus, { t, row: ROW, quiet: false }));

    expect(html).toContain('不兼容');
    expect(html).toContain('与 DeepSeek Harness 兼容的新版本发布后才能加载这个模块。');
    expect(html).not.toContain('@dsh-workbench/module-coding-missions');
    expect(html).not.toContain('不会加载它');
  });

  it('普通副注照旧显示', () => {
    const html = renderToStaticMarkup(
      h(MarketLineStatus, {
        t,
        row: { ...ROW, hint: undefined, note: { key: 'panels.market.moduleRefused', params: {} } },
        quiet: false,
      }),
    );

    expect(html).toContain(t('panels.market.moduleRefused'));
  });
});

