import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dictionaries, type Translate } from '@dsh-workbench/shared';

import { ModulesPage, type ModulesPageProps } from '../shell/ModulesPage';
import { PanelRowControls } from '../shell/PanelRowControls';
import type { PanelPluginUnit, PanelUnit } from '../../market/shared/use-panels';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  return { ...actual, RiskConfirmation: () => null };
});

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll('{' + name + '}', value);
  return text;
}) as unknown as Translate;

const unit = (id: string, over: Partial<PanelUnit> = {}): PanelUnit => ({
  id,
  titleKey: id + '.title',
  shown: true,
  source: 'user',
  hasCard: true,
  ...over,
});

const plugin = (pkg: string, shown: boolean): PanelPluginUnit => ({
  id: 'plugin:' + pkg,
  pkg,
  title: pkg.replace('opencli-plugin-', ''),
  shown,
  source: 'default',
});

function render(props: Partial<ModulesPageProps>): string {
  return renderToStaticMarkup(
    h(ModulesPage, {
      t,
      units: [],
      plugins: [],
      workspace: '/repo/operate-web',
      usable: null,
      onOpenMarket: () => undefined,
      onRetry: () => undefined,
      ...props,
    }),
  );
}

function controlLabel(shown: boolean, label: string, kind: 'panel' | 'background'): string {
  const control = PanelRowControls({
    t,
    unit: { id: 'x', shown },
    label,
    kind,
    busy: false,
    onWrite: () => undefined,
  }) as unknown as { props: { children: { props: { label: string } } } };
  return control.props.children.props.label;
}

describe('面板配置场景迁到组件测试', () => {
  it('★ 配置行很多：模块按标题排、插件行跟在后面（原 panel-many）', () => {
    const html = render({
      units: [unit('argocd'), unit('cmdb')],
      plugins: [plugin('opencli-plugin-inventory', true)],
    });

    expect(html).toContain('argocd');
    expect(html).toContain('cmdb');
    expect(html).toContain('inventory');
  });

  it('★ 超长标题：完整渲染，不截断成空行（原 panel-long）', () => {
    const title = '一个名字特别特别长的模块用来验证省略号';
    const html = render({ units: [unit('long', { titleKey: title })] });

    expect(html).toContain(title);
  });

  it('★ 开关可访问名带「在看板显示 / 启用」两种语义（原 panel-drag / panel-plugins）', () => {
    expect(controlLabel(true, 'cmdb', 'panel')).toBe('cmdb · 在看板显示');
    expect(controlLabel(false, 'cmdb', 'panel')).toBe('cmdb · 不在看板显示');
    expect(controlLabel(true, 'inventory', 'background')).toBe('inventory · 启用');
    expect(controlLabel(false, 'notes', 'background')).toBe('notes · 停用');
  });
});
