import { describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketAct } from '../../market/market-state/market-act';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import { MarketSceneView } from '../../market/market-sections/market-scene-view';
import { stateOf } from './market-view-fixture';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';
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

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll('{' + name + '}', String(params[name])),
    text,
  );
};

const act: MarketAct = Object.assign(async () => undefined, { many: async () => undefined });

const moduleRow: MarketRow = rowOf({
  id: 'issues',
  titleKey: 'issues.mine',
  state: 'installed',
  canUpdate: true,
  canUninstall: true,
});

describe('MarketScene 单对象接口与唯一确认框', () => {
  it('详情视图下场景根部只渲染一次卸载确认框', () => {
    const display = deriveMarketDisplay({ snapshot: { ...emptyMarketSnapshot(), serverNow: 2000 }, facts: { clientSessionStartedAt: 0, pending: null }, rows: [moduleRow] });
    const html = renderToStaticMarkup(
      h(MarketSceneView, {
        state: stateOf({
          t,
          self: undefined,
          shown: [moduleRow],
          display,
          pluginList: [],
          installedList: [moduleRow],
          pending: null,
          failed: null,
          notice: null,
          act,
          onConfirming: () => undefined,
          setDefault: async () => undefined,
          boardBusy: false,
          checks: { modules: null, plugins: null },
          onRecheck: () => undefined,
          rechecking: false,
          onOpenDetail: () => undefined,
          detailRow: moduleRow,
          detailShared: undefined,
          detailDependencies: [],
          confirming: 'issues',
          confirmingRow: moduleRow,
          rowById: new Map([[moduleRow.id, moduleRow]]),
          settled: true,
          nothing: false,
          onBack: () => undefined,
        }),
      }),
    );
    const ack = t('panels.market.confirmUninstallAck');
    expect(html).toContain(ack);
    expect(html.split(ack)).toHaveLength(2);
  });
});
