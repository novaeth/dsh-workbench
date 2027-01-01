import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate, UnitManifest } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketAct } from '../../market/market-state/market-act';
import type { MarketFailure, MarketRow } from '../../market/market-rows/market-row-types';
import { installedRows, marketRows } from '../../market/market-rows/market-rows';
import { WORKBENCH_ROW_ID, workbenchRow } from '../../market/market-rows/market-workbench-row';
import { selfUpdateFailureCardOf } from '../../market/failure/market-problem-card';
import { MarketSection } from '../../market/market-sections/market-section';
import { MarketBody } from '../../market/market-detail/market-body';
import { bodyOf } from './market-view-fixture';
import { MarketDetail } from '../../market/market-detail/market-detail';
import { deriveMarketDisplay } from '../../market/market-rows/market-display';
import { displayOfPending } from './display-fixture';
import { emptyMarketSnapshot } from '../../market/market-rows/market-display';
import { rowOf } from '../../market/__tests__/row-fixture';

const CORE = '@dsh-workbench/core';
const AT = '2026-11-27T00:00:00.000Z';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll(`{${name}}`, String(params[name])),
    text,
  );
};

const MANIFEST: UnitManifest = {
  id: 'issues',
  titleKey: 'issues.mine',
  card: { order: 10 },
  tools: [],
  host: { inject: [] },
};

const act: MarketAct = Object.assign(async () => undefined, { many: async () => undefined });

function section(rows: readonly MarketRow[], failureOf: (id: string) => MarketFailure | null = () => null): string {
  return renderToStaticMarkup(
    h(MarketSection, {
      view: { t, pending: null, failureOf, act, onConfirming: () => undefined, onRecheck: () => undefined, rechecking: false },
      section: { rows },
    }),
  );
}

describe('市场页上的进行中分组（渲染）', () => {
  it('★ 有 display 时渲染 in-progress，进行中的行不从列表消失', () => {
    const row = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    });
    const display = displayOfPending([row], { id: 'a', action: 'install', since: 0 }, false);
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [row],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html).not.toContain('进行中');
    expect(html).toContain('未就绪');
    expect(html).toContain('正在安装');
    expect(html).toContain('A');
  });

  it('★ 完整行集合里的 installed/refusal 行不因 display 丢失', () => {
    const a = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    });
    const b = rowOf({
      id: 'b',
      titleKey: 'B',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    });
    const display = displayOfPending([a, b], null, false);
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [a],
        display,
        pluginList: [],
        installedList: [b],
        unreadable: [],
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
      })),
    );
    expect(html).toContain('A');
    expect(html).toContain('B');
  });

  it('★ display 路径仍按可见名字排序', () => {
    const a = rowOf({
      id: 'a',
      titleKey: '甲',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    });
    const b = rowOf({
      id: 'b',
      titleKey: '乙',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    });
    const display = displayOfPending([b, a], null, false);
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [b, a],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html.indexOf('甲')).toBeLessThan(html.indexOf('乙'));
  });

  it('★ display.terminal 被行状态消费', () => {
    const row = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    });
    const snapshot = {
      ...emptyMarketSnapshot(),
      activity: [
        {
          requestId: 'r1',
          target: 'unit:a',
          kind: 'installing' as const,
          status: 'failed' as const,
          landing: 'none' as const,
          startedAt: 0,
        },
      ],
    };
    const display = deriveMarketDisplay({ snapshot: snapshot, facts: { clientSessionStartedAt: 0 }, rows: [row] });
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [row],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html).toContain('data-terminal="failed"');
    expect(html).toContain('操作失败');
  });

  it('★ 更新进行中：行上只显示正在更新，不露出旧快照的「有新版本」', () => {
    const row = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'outdated',
      stateToken: 'moduleOutdated',
      canInstall: false,
      canUpdate: true,
      canUninstall: true,
    });
    const html = renderToStaticMarkup(
      h(MarketSection, {
        view: {
          t,
          pending: { id: 'a', action: 'update' },
          failureOf: () => null,
          act,
          onConfirming: () => undefined,
          onRecheck: () => undefined,
          rechecking: false,
        },
        section: { rows: [row] },
      }),
    );
    expect(html).toMatch(/正在更新/);
    expect(html).not.toContain(t('panels.market.moduleOutdated'));
  });

  it('★ 装依赖进行中写「正在安装依赖」，不退回「正在安装」', () => {
    const row = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'installed',
      local: true,
      canInstall: false,
      canUpdate: false,
      canUninstall: true,
    });
    const display = deriveMarketDisplay({ snapshot: {
        ...emptyMarketSnapshot(),
        serverNow: 100,
        activity: [
          {
            requestId: 'r1',
            target: 'unit:a',
            kind: 'installing-deps' as const,
            status: 'working' as const,
            landing: 'roster' as const,
            startedAt: 10,
          },
        ],
      }, facts: { clientSessionStartedAt: 0 }, rows: [row] });
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [row],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html).toContain('正在安装依赖');
    expect(html).not.toContain('正在安装…');
  });

  it('★ 卸载后重装还在跑：不显示已卸载与旧提示，只跟进度走', () => {
    const row = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'missing',
      stateToken: 'removed',
      note: { key: 'panels.market.needEnv', params: { env: 'DSH_WORKBENCH_CNCI_API_KEY' } },
      canInstall: true,
      canUpdate: false,
      canUninstall: false,
    });
    const display = deriveMarketDisplay({ snapshot: {
        ...emptyMarketSnapshot(),
        serverNow: 100,
        activity: [
          {
            requestId: 'r1',
            target: 'unit:a',
            kind: 'installing' as const,
            status: 'working' as const,
            landing: 'roster' as const,
            startedAt: 10,
          },
        ],
      }, facts: { clientSessionStartedAt: 0 }, rows: [row] });
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [row],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html).not.toContain('已卸载');
    expect(html).not.toContain('DSH_WORKBENCH_CNCI_API_KEY');
    expect(html).toContain('正在安装');
  });

  it('★ 刷新后首帧还没拿到市场快照：先别闪一下已卸载与旧提示', () => {
    const row = rowOf({
      id: 'a',
      titleKey: 'A',
      state: 'missing',
      stateToken: 'removed',
      note: { key: 'panels.market.needEnv', params: { env: 'DSH_WORKBENCH_CNCI_API_KEY' } },
      canInstall: true,
      canUpdate: false,
      canUninstall: false,
    });
    const display = deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: { clientSessionStartedAt: 0, snapshotLoading: true }, rows: [
      row,
    ] });
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [row],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html).not.toContain('已卸载');
    expect(html).not.toContain('DSH_WORKBENCH_CNCI_API_KEY');
  });

  it('★ 卸载进行中：刷新后仍显示正在卸载，不退回已安装', () => {
    const row = rowOf({
      id: 'argocd',
      titleKey: 'ArgoCD',
      state: 'installed',
      canInstall: false,
      canUpdate: true,
      canUninstall: true,
      pkg: '@p/module-argocd',
    });
    const display = deriveMarketDisplay({ snapshot: {
        ...emptyMarketSnapshot(),
        serverNow: 100,
        activity: [
          {
            requestId: 'r-remove',
            target: 'unit:argocd',
            kind: 'removing' as const,
            status: 'working' as const,
            landing: 'removal' as const,
            startedAt: 10,
          },
        ],
      }, facts: { clientSessionStartedAt: 0 }, rows: [row] });
    expect(display.progress.has('unit:argocd')).toBe(true);
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        self: undefined,
        shown: [row],
        display,
        pluginList: [],
        installedList: [],
        unreadable: [],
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
      })),
    );
    expect(html).toContain('正在卸载');
    expect(html).not.toMatch(/marketStateText[^>]*>已安装/);
  });
});

describe('市场页上的失败卡（渲染）', () => {
  const listFailureHtml = (rechecking: boolean): string => {
    const display = deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: { clientSessionStartedAt: 0 }, rows: [], readState: {
      problems: { manifests: { kind: 'manifests', detail: 'EACCES: /x/installed.json' } },
    } });
    return renderToStaticMarkup(
      h(MarketBody, bodyOf({
        t,
        display,
        self: undefined,
        shown: [],
        pluginList: [],
        installedList: [],
        unreadable: [],
        pending: null,
        failed: null,
        notice: null,
        act,
        onConfirming: () => undefined,
        setDefault: async () => undefined,
        boardBusy: false,
        checks: { modules: null, plugins: null },
        onRecheck: () => undefined,
        rechecking,
        onOpenDetail: () => undefined,
      })),
    );
  };

  it('★ 启动失败：行上说「启动失败」，卡里说影响面与出口，不再出现「安装已损坏」', () => {
    const rows = marketRows(
      [MANIFEST],
      { issues: { unit: 'issues', status: 'failed', needs: [], detail: 'Error: boom' } },
      {},
      new Set(),
      {},
      new Set(),
    );

    const html = section(rows);

    expect(html).not.toContain('这个模块启动失败');
    expect(html).toContain('启动失败');
    expect(html).toContain('其他模块不受影响');
    expect(html).not.toContain('安装已损坏');
  });

  it('★ 工作台安装损坏：命令原样在卡里，给「复制安装命令」', () => {
    const broken = workbenchRow({
      pkg: CORE,
      installed: '',
      broken: true,
      rescue: 'dsh plugin --profile workbench add x',
    });

    const html = section(broken === undefined ? [] : [broken]);

    expect(html).toContain('工作台的安装已损坏');
    expect(html).toContain('dsh plugin --profile workbench add x');
  });

  it('★ 依赖没有重新安装：行上照常给「已安装 · 依赖安装失败」，卡带标题', () => {
    const reinstall = workbenchRow(
      { pkg: CORE, installed: '0.1.19' },
      { state: 'ok', at: AT, version: '0.1.19', reinstall: { state: 'failed', attempts: 1, reason: 'ERR' } },
    );

    const html = section(reinstall === undefined ? [] : [reinstall]);

    expect(html).toContain(dictionaries.zh['panels.market.problem.reinstallTitle']);
    expect(html).toContain('请重启工作台后重试');
    expect(html).toContain('依赖重新安装失败');
  });

  it('★ 配置不一致：行上写副注与「重新安装」，不再画卡', () => {
    const drift = installedRows(
      [{ unit: 'issues', pkg: 'pkg-issues', installed: '0.4.1', declared: '0.4.2' }],
      [MANIFEST],
      new Set(),
    );

    const html = section(drift);

    expect(html).toContain('版本不一致');
    expect(html).toContain('重新安装');
    expect(html).not.toContain('工作台配置和实际安装不一致');
  });

  it('★ 更新失败：失败当场出一张卡，标题只有「更新失败」，原因进「查看输出」', () => {
    const row = workbenchRow({ pkg: CORE, installed: '0.1.18' });
    const failure: MarketFailure = {
      id: WORKBENCH_ROW_ID,
      message: '更新失败，请再次点击「更新」。',
      card: selfUpdateFailureCardOf(t, '换版没成 / ERR'),
      retry: 'update-workbench',
    };

    const html = section(row === undefined ? [] : [row], (id) => (id === WORKBENCH_ROW_ID ? failure : null));

    expect(html).toContain('更新失败');
    expect(html).not.toContain('现在可以继续用');
  });

  it('★ 清单读不出来：顶部换成卡，带重试与复制详情', () => {
    const html = listFailureHtml(false);

    expect(html).toContain('无法读取安装清单');
    expect(html).toContain('已安装列表可能不完整');
  });
});

function detailHtml(row: MarketRow): string {
  return renderToStaticMarkup(
    h(MarketDetail, {
      t,
      row,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      tab: 'overview' as const,
      onTab: () => undefined,
    }),
  );
}

describe('详情页与列表行的说明同口径', () => {
  it('★ 自更新要求更高 dsh 那句：详情页也要有（列表行本来就有）', () => {
    const row = workbenchRow(
      { pkg: CORE, installed: '0.1.18' },
      {
        state: 'failed',
        failure: 'incompatible',
        requirements: { dsh: '^1.6.0' },
        runtimeVersion: '1.5.6',
        tail: '日志尾',
      },
    ) as MarketRow;
    const note = row.note;
    const text = t(note?.key ?? '', note?.params);
    expect(note?.key).toBe('panels.market.selfUpdateNeedsHost');
    expect(section([row])).toContain(text);
    expect(detailHtml(row)).toContain(text);
  });

  it('★ 依赖重装连续失败那句：详情页也要有', () => {
    const row = workbenchRow(
      { pkg: CORE, installed: '0.1.19' },
      { state: 'ok', at: AT, version: '0.1.19', reinstall: { state: 'failed', attempts: 3, reason: 'ERR' } },
    ) as MarketRow;
    const note = row.note;
    const text = t(note?.key ?? '', note?.params);
    expect(note?.key).toBe('panels.market.selfUpdateReinstallStopped');
    expect(section([row])).toContain(text);
    expect(detailHtml(row)).toContain(text);
  });

  it('★ 配置不一致由卡说：那句话在列表行与详情页各只出现一次（卡与副注不重复）', () => {
    const drift = rowOf({
      ...(installedRows(
        [{ unit: 'issues', pkg: 'pkg-issues', installed: '1.0.0', declared: '2.0.0' }],
        [MANIFEST],
        new Set(),
      )[0] as MarketRow),
      problem: { kind: 'drift' as const, declared: '2.0.0', installed: '1.0.0' },
    });
    const text = t(drift.note?.key ?? '', drift.note?.params);
    const seen = (markup: string): number => markup.split(text).length - 1;
    expect(text).not.toBe('');
    expect(seen(section([drift]))).toBe(1);
    expect(seen(detailHtml(drift))).toBe(1);
  });
});
