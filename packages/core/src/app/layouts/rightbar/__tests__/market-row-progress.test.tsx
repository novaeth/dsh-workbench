import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketAct } from '../market-state/market-act';
import type { MarketRow } from '../market-rows/market-row-types';
import type { Pending } from '../market-rows/market-view-text';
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

describe('工作台那一行：进度进控件位，结论与进度互斥', () => {
  it('★ 正在换：进度只在控件位说一遍，状态行不再重复', () => {
    const html = section(
      {
        ...WORKBENCH,
        state: 'outdated',
        note: undefined,
        version: { installed: '1.6.7', latest: '1.6.8' },
        selfUpdateProgress: { done: 2, total: 8, step: 'install' },
      },
      null,
    );

    expect(html).toContain('正在更新…');
    expect(html).toContain('2/8 · 安装版本');
    expect(html).not.toContain('正在更新 · ');
  });

  it('★ 已经待重启：进度不再和「重启后生效」并排', () => {
    const html = section(
      { ...WORKBENCH, selfUpdateProgress: { done: 8, total: 8, step: 'expect-boot' } },
      null,
    );

    expect(html).toContain('重启 dsh 后生效');
    expect(html).not.toContain('8/8');
  });

  it('★ 进度停住：控件位补一句「仍在进行」', () => {
    const html = section(
      {
        ...WORKBENCH,
        state: 'outdated',
        note: undefined,
        version: { installed: '1.6.7', latest: '1.6.8' },
        selfUpdateProgress: { done: 2, total: 8, step: 'install', slow: true },
      },
      null,
    );

    expect(html).toContain('仍在进行，可能较慢');
  });

  it('★ 装好之后安静；有结论时必须说话', () => {
    const quiet = section(
      { ...WORKBENCH, state: 'installed', note: undefined, version: { installed: '1.6.8' } },
      null,
    );
    const failed = section(
      {
        ...WORKBENCH,
        state: 'installed',
        version: { installed: '1.6.8' },
        note: { key: 'panels.market.selfUpdateRetry', params: {}, tone: 'alert' },
      },
      null,
    );

    expect(quiet).not.toContain('已安装');
    expect(failed).toContain('更新失败，请再次点击');
  });

  it('★ 失败卡从行上的数据来：刷新也在，带重试与输出入口', () => {
    const html = section(
      {
        ...WORKBENCH,
        state: 'outdated',
        version: { installed: '1.6.7', latest: '1.6.8' },
        note: { key: 'panels.market.selfUpdateRetry', params: {}, tone: 'alert' },
        problem: { kind: 'self-update', detail: '装这一版没成 / ERR_PNPM_FIXTURE' },
      },
      null,
    );

    expect(html).toContain('更新失败');
    expect(html).toContain('更新失败，请再次点击「更新」。');
    expect(html).toContain('marketFailureSeat');
  });
});
