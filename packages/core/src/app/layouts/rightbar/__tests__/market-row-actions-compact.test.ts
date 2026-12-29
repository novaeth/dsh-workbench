import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement as h, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dictionaries, type Translate, type UnitManifest } from '@dsh-workbench/shared';
import { installedRows, marketActions } from '../market-rows/market-rows';
import { MarketRowControls } from '../market-sections/market-section';
import { MarketDefaultConfirm } from '../market-sections/MarketDefaultConfirm';
import type { MarketRow } from '../market-rows/market-row-types';
import { rowOf } from './row-fixture';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  return {
    ...actual,
    Button: (props: { readonly [key: string]: unknown }): ReactElement => {
      const { variant: _variant, size: _size, icon, children, ...rest } = props;
      return h('button', rest as Record<string, unknown>, icon as ReactNode, children as ReactNode);
    },
    Tooltip: (props: { readonly children?: ReactNode }): ReactElement =>
      h('span', null, props.children),
    Modal: (props: {
      readonly title?: ReactNode;
      readonly description?: ReactNode;
      readonly children?: ReactNode;
      readonly footer?: ReactNode;
    }): ReactElement => h('div', { role: 'dialog' }, props.title, props.description, props.children, props.footer),
  };
});

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const t: Translate = (key, params) => {
  let text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll('{' + name + '}', String(value));
  return text;
};

const unit: UnitManifest = {
  id: 'issues',
  titleKey: 'issues.mine',
  card: { order: 10 },
  tools: [],
  host: { inject: [] },
};

function controls(row: MarketRow, compact: boolean): string {
  return renderToStaticMarkup(
    h(MarketRowControls, {
      t,
      row,
      compact,
      pending: null,
      onRequest: () => undefined,
    }),
  );
}

describe('行内只留一颗主按钮', () => {
  it('★ 市场行用 compact；详情仍给全部动作', () => {
    const source = read('market-sections/market-section.tsx');
    expect(source).toContain('const actions = compact ? listActions.slice(0, 1) : allActions;');
    expect(source).toMatch(/onRequest=\{\(action\) => onAct\(action\)\}[\s\S]{0,120}compact/);
    expect(source).not.toContain("action === '");
    expect(source).not.toContain('CONFIRM_ACTIONS');
    expect(source).toContain('actionSpecOf(action).confirm.kind');
    expect(source).toContain('spec.shape.control');
    expect(source).toContain('spec.shape.danger');
    expect(source).toContain('confirmingRisk.titleKey');
  });

  it('★ 列表只给非卸载动作里的第一颗（更新在前，卸载只在详情）', () => {
    const row = installedRows(
      [{ unit: 'issues', pkg: '@p/issues', installed: '0.1.0', latest: '0.2.0' }],
      [unit],
      new Set(),
    )[0]!;
    expect(marketActions(row).slice(0, 1)).toEqual(['update-bundle']);
    expect(marketActions(row).slice(-1)).toEqual(['remove-bundle']);
    const listHtml = controls(row, true);
    expect(listHtml).toContain(t('panels.market.update'));
    expect(listHtml).not.toContain(t('panels.market.uninstall'));
  });

  it('★ 已安装行只剩卸载时列表不显示卸载，详情仍显示', () => {
    const row = installedRows(
      [{ unit: 'issues', pkg: '@p/issues', installed: '0.1.0' }],
      [unit],
      new Set(),
    )[0]!;
    expect(marketActions(row)).toEqual(['remove-bundle']);
    expect(controls(row, true)).not.toContain('<button');
    expect(controls(row, false)).toContain(t('panels.market.uninstall'));
    const withSwitch = controls({ ...row, defaultShown: true }, true);
    expect(withSwitch).toContain('marketSwitchSeat');
    expect(withSwitch).not.toContain('::before');
  });

  it('★ 插件行只剩卸载时列表同样不显示卸载', () => {
    const row: MarketRow = rowOf({
      id: 'plugin:@p/x',
      titleKey: 'X',
      canUninstall: true,
      kind: 'plugin',
    });
    expect(marketActions(row)).toEqual(['uninstall-plugin']);
    expect(controls(row, true)).not.toContain('<button');
    expect(controls(row, false)).toContain(t('panels.market.uninstall'));
  });

  it('★ 开启全局默认弹二次确认：写明可在工作区配置单独开启', () => {
    const source = read('market-sections/MarketDefaultSwitch.tsx');
    expect(source).toContain('if (next) setConfirmDefaultOn(true);');
    expect(source).toContain('onDefault?.(false);');
    expect(source).toContain('onDefault?.(true);');

    const html = renderToStaticMarkup(
      h(MarketDefaultConfirm, {
        t,
        name: '示例模块',
        onCancel: () => undefined,
        onConfirm: () => undefined,
      }),
    );
    expect(html).toContain('所有工作区中启用「示例模块」？');
    expect(html).not.toContain('模块？');
    const pluginHtml = renderToStaticMarkup(
      h(MarketDefaultConfirm, {
        t,
        name: '示例插件',
        plugin: true,
        onCancel: () => undefined,
        onConfirm: () => undefined,
      }),
    );
    expect(pluginHtml).toContain('所有工作区中启用「示例插件」？');
    expect(pluginHtml).not.toContain('插件？');
    expect(html).toContain('如果只需在指定的工作区启用，请在「工作区配置」中设置。');
    expect(html).toContain('所有工作区启用');

    const carded = installedRows(
      [{ unit: 'issues', pkg: '@p/issues', installed: '0.1.0' }],
      [{ ...unit, card: null }],
      new Set(),
    )[0]!;
    expect(carded.defaultKind).toBe('background');
  });
});
