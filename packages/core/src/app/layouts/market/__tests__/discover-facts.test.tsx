import { describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import type {
  DiscoverEntry,
  DiscoverVersionRow,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { DiscoverFacts } from '../discover/discover-facts';
import { DiscoverDetail } from '../discover/discover-detail';
import { DiscoverConfirm } from '../discover/discover-confirm';
import factStyles from '../fact-rows.module.css';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  return {
    ...actual,
    Modal: ({
      children,
      footer,
      title,
    }: {
      readonly children?: ReactNode;
      readonly footer?: ReactNode;
      readonly title?: string;
    }) => h('div', null, title, children, footer),
  };
});

vi.mock('../add/use-add-task', () => ({
  useAddTask: () => null,
}));

vi.mock('../../rightbar/market-state/market-transient-state', () => ({
  useMarketTransient: () => ({ pending: null }),
}));

const t = ((key: string) => key) as Translate;

function version(overrides: Partial<DiscoverVersionRow> = {}): DiscoverVersionRow {
  return {
    version: '1.0.0',
    source: { type: 'git', url: 'ssh://git/repo.git', commit: 'a'.repeat(40), path: 'packages/demo' },
    compat: 'ok',
    install: 'not-installed',
    prerelease: false,
    publishTimestamp: 1700000000,
    ...overrides,
  };
}

function entry(overrides: Partial<DiscoverEntry> = {}): DiscoverEntry {
  const versions = overrides.versions ?? [version()];
  return {
    name: '@a/demo',
    title: { zh: '演示', en: 'Demo' },
    description: { zh: '一个演示模块', en: 'a demo' },
    author: 'ada',
    labels: ['workbench'],
    versions,
    latestVersion: versions[0]?.version,
    ...overrides,
  };
}

describe('DiscoverFacts 组件', () => {
  it('★ 先画可选 author 行，再画带标签与 code 的 fact 行', () => {
    const html = renderToStaticMarkup(
      h(DiscoverFacts, {
        t,
        author: 'ada',
        rows: [
          { kind: 'commit', labelKey: 'panels.discover.factCommit', value: 'a'.repeat(40) },
          { kind: 'directory', labelKey: 'panels.discover.factDirectory', value: 'packages/demo' },
        ],
      }),
    );

    expect(html).toContain('panels.discover.factAuthor');
    expect(html).toContain('ada');
    expect(html.indexOf('panels.discover.factAuthor')).toBeLessThan(
      html.indexOf('panels.discover.factCommit'),
    );
    expect(html).toContain('panels.discover.factDirectory');
    expect(html).toContain('packages/demo');
    expect(html).toContain('<code');
    expect(html).toContain(`class="${factStyles.discoverFactRow}"`);
    expect(html).toContain(`class="${factStyles.discoverFactKind}"`);
    expect(html).toContain(`class="${factStyles.discoverFactValue}"`);
    expect(html).toContain(`class="${factStyles.discoverCode}"`);
  });

  it('没有 author 就不画 author 行；空列表不画 fact 行', () => {
    const html = renderToStaticMarkup(
      h(DiscoverFacts, {
        t,
        rows: [{ kind: 'package', labelKey: 'panels.discover.factPackage', value: '@a/demo' }],
      }),
    );
    expect(html).not.toContain('panels.discover.factAuthor');

    expect(renderToStaticMarkup(h(DiscoverFacts, { t, rows: [] }))).not.toContain('discoverFact');
  });
});

describe('详情与确认弹窗只传来源事实数据', () => {
  it('★ 详情显示 repository、commit 与目录，并保留作者行', () => {
    const fixture = entry();
    const html = renderToStaticMarkup(
      h(DiscoverDetail, {
        t,
        locale: 'zh',
        entry: fixture,
        market: '团队索引',
        onBack: () => undefined,
        onInstall: () => undefined,
        onShowInstalled: () => undefined,
      }),
    );

    expect(html).toContain('panels.discover.factAuthor');
    expect(html).toContain('ada');
    expect(html).toContain('ssh://git/repo.git');
    expect(html).toContain('a'.repeat(40));
    expect(html).toContain('packages/demo');
  });

  it('★ 确认弹窗在 git 来源时显式过滤 repository，保留 author 与其余事实', () => {
    const fixture = entry();
    const html = renderToStaticMarkup(
      h(DiscoverConfirm, {
        t,
        locale: 'zh',
        choice: { entry: fixture, version: version() },
        transports: {},
        onCancel: () => undefined,
        onConfirm: () => undefined,
      }),
    );

    expect(html).toContain('panels.discover.factAuthor');
    expect(html).toContain('ada');
    expect(html).not.toContain('ssh://git/repo.git');
    expect(html).toContain('a'.repeat(40));
    expect(html).toContain('packages/demo');
  });

  it('★ 确认弹窗 npm 来源显示 registry 行', () => {
    const fixture = entry();
    const npm = version({ source: { type: 'npm', registry: 'https://r.example/' } });
    const html = renderToStaticMarkup(
      h(DiscoverConfirm, {
        t,
        locale: 'zh',
        choice: { entry: fixture, version: npm },
        transports: {},
        onCancel: () => undefined,
        onConfirm: () => undefined,
      }),
    );

    expect(html).toContain('panels.discover.factPackage');
    expect(html).toContain('@a/demo');
    expect(html).toContain('https://r.example/');
  });
});
