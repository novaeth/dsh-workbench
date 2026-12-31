import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { DetailShell, detailIdPrefixOf, type DetailShellProps } from '../detail/detail-shell';

const t = ((key: string, params?: Readonly<Record<string, string>>) =>
  params === undefined ? key : `${key}:${Object.values(params).join(',')}`) as Translate;

const BASE: DetailShellProps = {
  rowId: '@a/demo',
  t,
  onBack: () => undefined,
  icon: null,
  tab: 'overview',
  variant: 'discover',
  title: '演示',
  pkg: '@a/demo',
  version: '1.0.0',
  overview: h('p', null, '概览内容'),
};

describe('详情页外壳：三个详情页共用同一套页框 · tab · aria · 文档面板', () => {
  it('★ 概览面板的 id / tab / tabpanel / aria 接线由同一处生成', () => {
    const html = renderToStaticMarkup(h(DetailShell, BASE));

    expect(html).toContain('data-market-detail="@a/demo"');
    expect(html).toContain('id="market-detail--a-demo-tab-overview"');
    expect(html).toContain('aria-controls="market-detail--a-demo-panel-overview"');
    expect(html).toContain('id="market-detail--a-demo-panel-overview"');
    expect(html).toContain('aria-labelledby="market-detail--a-demo-tab-overview"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('panels.discover.detailTabs');
    expect(html).toContain('概览内容');
  });

  it('★ 文档 tab 缺包名或版本时统一给缺失提示，不再各页自己写分支', () => {
    const html = renderToStaticMarkup(
      h(DetailShell, { ...BASE, tab: 'changelog', pkg: undefined, version: undefined }),
    );

    expect(html).toContain('id="market-detail--a-demo-panel-changelog"');
    expect(html).toContain('aria-labelledby="market-detail--a-demo-tab-changelog"');
    expect(html).toContain('panels.discover.docMissing');
    expect(html).toContain('panels.discover.docChangelog');
    expect(html).not.toContain('概览内容');
  });

  it('idPrefix 把包名里的非法字符统一换成连字符，前缀由调用方按详情类型给', () => {
    expect(detailIdPrefixOf('installed-detail', '@a/demo')).toBe('installed-detail--a-demo');
    expect(detailIdPrefixOf('shared-detail', 'lib:foo/baz')).toBe('shared-detail-lib-foo-baz');
  });
});
