import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dictionaries, type Translate } from '@dsh-workbench/shared';
import { UninstallConfirm } from '../../market/market-detail/market-uninstall';
import { rowOf } from '../../market/__tests__/row-fixture';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  return {
    ...actual,
    RiskConfirmation: ({
      title,
      description,
      acknowledgeLabel,
    }: {
      readonly title: string;
      readonly description: string;
      readonly acknowledgeLabel: string;
    }) => h('div', null, title, description, acknowledgeLabel),
  };
});

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll('{' + name + '}', value);
  return text;
}) as unknown as Translate;

const row = rowOf({ id: 'argocd', label: 'argocd', state: 'installed', canUninstall: true });

describe('卸载确认迁到单测', () => {
  it('★ 问一遍「卸载 argocd？」，勾确认后才落笔（原 market-confirm）', () => {
    const html = renderToStaticMarkup(
      h(UninstallConfirm, {
        t,
        confirming: 'argocd',
        row,
        onClose: () => undefined,
        act: async () => undefined,
        rowById: new Map([['argocd', row]]),
      }),
    );

    expect(html).toContain('卸载「argocd」？');
    expect(html).toContain('我明白：卸载后如需再次使用，需要重新安装。');
    expect(html).toContain('卸载');
  });
});
