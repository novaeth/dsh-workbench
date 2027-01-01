import { createElement as h, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dictionaries, type Translate } from '@dsh-workbench/shared';
import type { MarketAct } from '../../market/market-state/market-act';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import { MarketSection } from '../../market/market-sections/market-section';
import { MarketBody } from '../../market/market-detail/market-body';
import { bodyOf } from './market-view-fixture';
import { rowOf } from '../../market/__tests__/row-fixture';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  return {
    ...actual,
    Button: (props: { readonly [key: string]: unknown }): ReactElement => {
      const { variant: _variant, size: _size, icon, children, ...rest } = props;
      return h('button', rest as Record<string, unknown>, icon as ReactNode, children as ReactNode);
    },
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

const WORKBENCH: MarketRow = rowOf({
  id: 'workbench:self',
  titleKey: 'panels.market.workbenchName',
  kind: 'workbench',
  state: 'installed',
  canCheckUpdate: true,
  version: { installed: '1.6.8' },
});

function section(
  row: MarketRow,
  onCheckRow: (() => void) | undefined,
  checking = false,
  failed = false,
): string {
  return renderToStaticMarkup(
    h(MarketSection, {
      view: { t, pending: null, failureOf: () => null, act, onConfirming: () => undefined, onRecheck: () => undefined, rechecking: false },
      section: {
        rows: [row],
        ...(onCheckRow === undefined ? {} : { check: { onCheck: onCheckRow, checking, failed } }),
      },
    }),
  );
}

function findFirst(node: unknown, type: unknown): ReactElement | undefined {
  if (node === null || node === undefined || typeof node === 'boolean' || typeof node === 'string') {
    return undefined;
  }
  if (Array.isArray(node)) {
    for (const one of node) {
      const found = findFirst(one, type);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const element = node as { type?: unknown; props?: { children?: unknown } };
  if (element.type === type) return node as ReactElement;
  return findFirst(element.props?.children, type);
}

describe('工作台那一行右侧的「检查更新」', () => {
  it('★ 安静时留一颗「检查更新」', () => {
    expect(section(WORKBENCH, () => undefined)).toContain('检查更新');
  });

  it('★ 有更该做的事、目录安装、或已有失败卡时不抢这颗钮', () => {
    expect(section(rowOf({ ...WORKBENCH, canUpdate: true }), () => undefined)).not.toContain('检查更新');
    expect(section({ ...WORKBENCH, canCheckUpdate: false, local: true }, () => undefined)).not.toContain(
      '检查更新',
    );
    expect(section({ ...WORKBENCH, problem: { kind: 'reinstall' } }, () => undefined)).not.toContain(
      '检查更新',
    );
    expect(
      section({ ...WORKBENCH, state: 'pending-restart', canCheckUpdate: false }, () => undefined),
    ).not.toContain('检查更新');
  });

  it('★ 面板没接上检查入口时不画一颗点了没反应的钮', () => {
    expect(section(WORKBENCH, undefined)).not.toContain('检查更新');
  });

  it('★ 检查中按「正在更新」的样子显示进度，不再挂按钮', () => {
    const html = section(WORKBENCH, () => undefined, true);

    expect(html).toContain('正在检查更新…');
    expect(html).not.toContain('<button');
  });

  it('★ 检查失败后按钮变成「重试」，再点一次就重查', () => {
    expect(section(WORKBENCH, () => undefined, false, true)).toContain('重试');
  });

  it('★ 点这颗钮只重查工作台自己的版本，不碰模块与能力', () => {
    const onCheckWorkbench = vi.fn();
    const tree = MarketBody(bodyOf({
      t,
      self: WORKBENCH,
      shown: [],
      pluginList: [],
      installedList: [],
      pending: null,
      failed: null,
      notice: null,
      act,
      onConfirming: () => undefined,
      setDefault: async () => undefined,
      boardBusy: false,
      checks: { modules: null, plugins: null },
      workbenchCheck: { checking: true, failed: false, checkedAt: null },
      onCheckWorkbench,
      onRecheck: () => undefined,
      rechecking: false,
    }));
    const selfSection = findFirst(tree, MarketSection);
    const props = selfSection?.props as
      | { view?: { check?: { onCheck?: () => void; checking?: boolean } } }
      | undefined;
    expect(props?.view?.check?.checking).toBe(true);
    props?.view?.check?.onCheck?.();
    expect(onCheckWorkbench).toHaveBeenCalledWith();
  });
});
