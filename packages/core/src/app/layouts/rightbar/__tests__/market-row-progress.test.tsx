import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketAct } from '../market-act';
import type { MarketRow } from '../market-row-types';
import type { Pending } from '../market-view-text';
import { MarketSection } from '../market-section';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll('{' + name + '}', String(params[name])),
    text,
  );
};

const act: MarketAct = Object.assign(async () => undefined, { many: async () => undefined });

const WORKBENCH: MarketRow = {
  id: 'workbench:self',
  titleKey: 'panels.market.workbenchName',
  workbench: true,
  state: 'pending-restart',
  canInstall: false,
  canUpdate: false,
  canUninstall: false,
  version: { installed: '1.6.8' },
  note: { key: 'panels.market.selfUpdatePendingRestart', params: { host: 'dsh' }, tone: 'plain' },
};

function section(row: MarketRow, pending: Pending | null): string {
  return renderToStaticMarkup(
    h(MarketSection, {
      t,
      rows: [row],
      pending,
      failureOf: () => null,
      act,
      confirmActions: [],
      onConfirming: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
    }),
  );
}

describe('工作台那一行的「进度 / 结论」只留一句（渲染）', () => {
  it('★ 已经待重启，更新那一笔还在途 → 只留「重启后生效」，不再并排挂「正在更新…」', () => {
    const html = section(WORKBENCH, { id: 'workbench:self', action: 'update-workbench' });

    expect(html).toContain('重启 dsh 后生效');
    expect(html).not.toContain('正在更新…');
  });

  it('★ 还没落地（行上没有结论）→ 在途那一笔照旧说「正在更新…」', () => {
    const html = section(
      { ...WORKBENCH, state: 'outdated', note: undefined, version: { installed: '1.6.7', latest: '1.6.8' } },
      { id: 'workbench:self', action: 'update-workbench' },
    );

    expect(html).toContain('正在更新…');
    expect(html).not.toContain('重启 dsh 后生效');
  });

  it('★ 待重启时在途的是迁移 → 迁移的进度照旧留着，不跟着被收掉', () => {
    const html = section(WORKBENCH, { id: 'workbench:self', action: 'migrate-workbench' });

    expect(html).toContain('正在迁移…');
    expect(html).toContain('重启 dsh 后生效');
  });

  it('★ 别的模块行的在途进度不受这条规则牵连', () => {
    const html = section(
      { ...WORKBENCH, id: 'issues', titleKey: 'issues.mine', workbench: false, state: 'outdated' },
      { id: 'issues', action: 'update-bundle' },
    );

    expect(html).toContain('正在更新…');
  });
});
