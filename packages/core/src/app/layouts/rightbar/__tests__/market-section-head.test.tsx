import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dictionaries, type Translate } from '@dsh-workbench/shared';
import type { MarketAct } from '../market-state/market-act';
import { MarketSection } from '../market-sections/market-section';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll('{' + name + '}', String(params[name])),
    text,
  );
};

const act: MarketAct = Object.assign(async () => undefined, { many: async () => undefined });

function head(): string {
  return renderToStaticMarkup(
    h(MarketSection, {
      t,
      titleKey: 'panels.market.sectionPlugins',
      rows: [],
      pending: null,
      failureOf: () => null,
      act,
      confirmActions: [],
      onConfirming: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      keepHead: true,
    }),
  );
}

describe('市场段头', () => {
  it('★ 已安装插件标题去掉了「的」', () => {
    expect(dictionaries.zh['panels.market.sectionPlugins']).toBe('已安装插件');
  });

  it('★ 段头只留标题：不摆图标、不摆数量', () => {
    const html = head();
    expect(html).toContain('已安装插件');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('>0<');
  });
});
