import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketAct } from '../../market/market-state/market-act';
import { marketActOf } from '../../market/market-state/market-act';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import type { MarketFailure } from '../../market/market-rows/market-row-types';
import type { Pending } from '../../market/market-rows/market-pending-rows';
import type { SharedRow } from '../../market/market-detail/market-shared-rows';
import { MarketBody } from '../../market/market-detail/market-body';
import { MarketSceneView } from '../../market/market-sections/market-scene-view';
import { bodyOf, stateOf } from './market-view-fixture';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';
import { rowOf } from '../../market/__tests__/row-fixture';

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
  updateDependency: true,
  dependencyIds: ['lib:sharp'],
});

const sharedRow: SharedRow = {
  id: 'lib:sharp',
  kind: 'lib',
  label: 'sharp',
  usedByKeys: ['issues.mine'],
  state: 'outdated',
  canUpdate: true,
  version: { installed: '0.32.0', latest: '0.33.0' },
};

function displayWithFailedDependency(input: {
  readonly rows: readonly MarketRow[];
  readonly pending: Pending | null;
  readonly requestId: string;
  readonly origin?: string | undefined;
}): ReturnType<typeof deriveMarketDisplay> {
  const snapshot = {
    ...emptyMarketSnapshot(),
    serverNow: 2000,
    activity: [
      {
        requestId: input.requestId,
        target: 'shared:lib:sharp',
        kind: 'updating-deps' as const,
        status: 'failed' as const,
        landing: 'shared' as const,
        startedAt: 1000,
        ...(input.origin === undefined ? {} : { origin: input.origin }),
        failure: '安装脚本等待批准：sharp。用户批准后重试。',
      },
    ],
  };
  return deriveMarketDisplay({ snapshot: snapshot, facts: { clientSessionStartedAt: 0, pending: input.pending }, rows: input.rows });
}

const pending: Pending = {
  id: 'issues',
  action: 'update-dependency',
  since: 2000,
  targets: ['lib:sharp'],
  requestId: 'req-new',
};

const bodyProps = {
  t,
  self: undefined,
  shown: [moduleRow],
  pluginList: [],
  installedList: [moduleRow],
  notice: null,
  act,
  onConfirming: () => undefined,
  setDefault: async () => undefined,
  boardBusy: false,
  checks: { modules: null, plugins: null },
  onRecheck: () => undefined,
  rechecking: false,
};

describe('更新依赖触发批准：点同意后在途期间不再闪旧 journal 错误卡', () => {
  it('★ 点同意那一刻：待批准失败先清掉、动作进入在途，旧 journal 失败不再露出', async () => {
    let pendingState: Pending | null = null;
    let failedState: MarketFailure | null = {
      id: 'issues',
      action: 'update-dependency',
      pendingBuilds: ['sharp'],
      message: '安装脚本等待批准：sharp。用户批准后重试。',
    };
    let release: (() => void) | undefined;
    const sent: Record<string, unknown>[] = [];
    const actClick = marketActOf({
      t,
      rowOf: (id) => (id === moduleRow.id ? moduleRow : undefined),
      seats: {
        setPending: (next) => {
          pendingState = next;
        },
        setHeld: () => undefined,
        setConfirming: () => undefined,
        setFailed: (next) => {
          failedState = next;
        },
        setNotice: () => undefined,
      },
      send: (body) => {
        sent.push(body);
        return new Promise((resolve) => {
          release = () => resolve({ ok: false, origin: 'transport', message: 'test', journaled: false } as never);
        });
      },
      onChanged: () => undefined,
    });
    const pendingRun = actClick('issues', 'update-dependency', { approvedBuilds: ['sharp'] });
    expect(sent[0]).toMatchObject({
      action: 'update-dependency',
      id: 'lib:sharp',
      origin: 'issues',
      approvedBuilds: ['sharp'],
    });
    expect(pendingState).toMatchObject({ id: 'issues', action: 'update-dependency' });
    expect(failedState).toBeNull();
    const display = displayWithFailedDependency({
      rows: [moduleRow],
      pending: pendingState,
      requestId: 'req-old',
      origin: 'unit:issues',
    });
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({ ...bodyProps, display, pending: pendingState, failed: failedState })),
    );
    expect(html).toContain(t('panels.market.updatingDeps'));
    expect(html).not.toContain(t('panels.market.failure.operation'));
    release?.();
    await pendingRun;
  });

  it('★ 模块列表行：在途时只显示正在更新，不渲染上一笔失败卡', () => {
    const display = displayWithFailedDependency({
      rows: [moduleRow],
      pending,
      requestId: 'req-old',
      origin: 'unit:issues',
    });
    const html = renderToStaticMarkup(
      h(MarketBody, bodyOf({
        ...bodyProps,
        display,
        pending,
        failed: null,
      })),
    );
    expect(html).toContain(t('panels.market.updatingDeps'));
    expect(html).not.toContain(t('panels.market.failure.operation'));
  });

  it('★ 模块详情页：在途时只显示正在更新，不渲染上一笔失败卡', () => {
    const display = displayWithFailedDependency({
      rows: [moduleRow],
      pending,
      requestId: 'req-old',
      origin: 'unit:issues',
    });
    const html = renderToStaticMarkup(
      h(MarketSceneView, {
        state: stateOf({
          ...bodyProps,
          display,
          pending,
          failed: null,
          detailRow: moduleRow,
          detailShared: undefined,
          detailDependencies: [],
          confirming: null,
          confirmingRow: undefined,
          rowById: new Map([[moduleRow.id, moduleRow]]),
          settled: true,
          nothing: false,
          onOpenDetail: () => undefined,
          onBack: () => undefined,
        }),
      }),
    );
    expect(html).toContain(t('panels.market.updatingDeps'));
    expect(html).not.toContain(t('panels.market.failure.operation'));
  });

  it('★ 共用依赖详情页：在途时只显示正在更新，不渲染上一笔失败卡', () => {
    const sharedPending: Pending = {
      id: 'lib:sharp',
      action: 'update-dependency',
      since: 2000,
      requestId: 'req-shared-new',
    };
    const display = displayWithFailedDependency({
      rows: [],
      pending: sharedPending,
      requestId: 'req-shared-old',
    });
    const html = renderToStaticMarkup(
      h(MarketSceneView, {
        state: stateOf({
          ...bodyProps,
          display,
          pending: sharedPending,
          failed: null,
          detailRow: undefined,
          detailShared: sharedRow,
          detailDependencies: [],
          confirming: null,
          confirmingRow: undefined,
          rowById: new Map(),
          settled: true,
          nothing: false,
          onOpenDetail: () => undefined,
          onBack: () => undefined,
        }),
      }),
    );
    expect(html).toContain(t('panels.market.updatingDeps'));
    expect(html).not.toContain(t('panels.market.failure.operation'));
  });

  it('本次请求自己的失败不被本地 pending 压掉', () => {
    const display = displayWithFailedDependency({
      rows: [moduleRow],
      pending,
      requestId: 'req-new',
      origin: 'unit:issues',
    });
    expect(display.failures.map((failure) => failure.requestId)).toEqual(['req-new']);
  });

  it('别的行的旧失败不受本行 pending 影响', () => {
    const display = displayWithFailedDependency({
      rows: [moduleRow],
      pending,
      requestId: 'req-old',
      origin: 'unit:other',
    });
    expect(display.failures.map((failure) => failure.id)).toEqual(['other']);
  });
});
