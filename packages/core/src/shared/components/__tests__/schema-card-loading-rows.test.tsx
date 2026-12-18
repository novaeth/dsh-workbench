import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CardView, SuiteWorld, Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';

import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { SchemaCardView } from '../SchemaCardView';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll(`{${name}}`, String(params[name])),
    text,
  );
};

const world: SuiteWorld = {
  workspaces: { items: [], archivedSessionIds: [], pinnedSessionIds: [] },
  sessions: { byId: {}, projectionsBySession: {} },
  manifests: [],
  panelConfig: null,
  capabilities: null,
  current: { sessionId: null, workspace: null },
};

const VIEW: CardView = {
  version: 1,
  titleKey: 'probe.title',
  read: { route: 'probe', map: () => ({ phase: 'ready', model: 'ok' }) },
  custom: () => h('p', null, '读到数了'),
};

const LOADING: ResourceState<unknown> = { phase: 'loading' };
const READY: ResourceState<unknown> = { phase: 'ready', value: [] };

function render(view: CardView, state: ResourceState<unknown>): string {
  return renderToStaticMarkup(
    h(SchemaCardView, {
      unit: 'probe',
      view,
      state,
      refreshing: state.phase === 'loading',
      world,
      refreshToken: 0,
      onRefresh: () => undefined,
      onNavigate: () => undefined,
      onOpenMarket: () => undefined,
      onSummary: () => undefined,
      t,
    }),
  );
}

function skeletonRowsOf(html: string): number {
  return (html.match(/wb-skeletonRow/g) ?? []).length;
}

describe('schema 卡的骨架行数', () => {
  it('★ 没给 loadingRows：照旧画 2 行', () => {
    expect(skeletonRowsOf(render(VIEW, LOADING))).toBe(2);
  });

  it('★ 给了 loadingRows 就按模块写的行数画（单条摘要卡给 1 行）', () => {
    expect(skeletonRowsOf(render({ ...VIEW, loadingRows: 1 }, LOADING))).toBe(1);
    expect(skeletonRowsOf(render({ ...VIEW, loadingRows: 2 }, LOADING))).toBe(2);
  });

  it('读到数后不再画骨架，行数只作用于加载态', () => {
    const html = render({ ...VIEW, loadingRows: 1 }, READY);
    expect(html).toContain('读到数了');
    expect(skeletonRowsOf(html)).toBe(0);
  });
});
