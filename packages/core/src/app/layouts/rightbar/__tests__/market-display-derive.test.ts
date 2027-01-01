import { describe, expect, it } from 'vitest';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import type { Pending } from '../../market/market-rows/market-pending-rows';
import { rowOf } from '../../market/__tests__/row-fixture';

const row = (over: Partial<Parameters<typeof rowOf>[0]> = {}): MarketRow =>
  rowOf({
    id: 'delivery',
    titleKey: 'delivery.cardTitle',
    state: 'outdated',
    canUpdate: true,
    canUninstall: true,
    pkg: '@p/module-delivery',
    ...over,
  });

const snapshot = (over: Partial<MarketSnapshot> = {}): MarketSnapshot => ({
  ...emptyMarketSnapshot(),
  ...over,
});

const removal: Pending = {
  id: 'gadget',
  action: 'remove-bundle',
  titleKey: 'gadget.cardTitle',
  label: 'Gadget',
  pkg: '@p/gadget',
  version: '1.0.0',
};

describe('市场显示一次推导：行事实与宿主事实合到一个结果', () => {
  it('pending 行、pinned 行、checking 与 terminal 一次合并，优先级固定', () => {
    const display = deriveMarketDisplay({
      snapshot: snapshot({
        restartRequired: [
          {
            target: 'unit:delivery',
            kind: 'module',
            state: 'pending',
            since: 0,
            requestId: 'req-restart',
            reason: 'applied',
          },
        ],
      }),
      facts: { clientSessionStartedAt: 0, checking: true, pending: removal },
      rows: [row({ state: 'unknown' }), row({ id: 'inventory', state: 'unknown' })],
      removing: 'gadget',
      pinned: row({ state: 'outdated', version: { installed: '1.0.0' } }),
      names: new Map([['gadget', '小工具']]),
    });
    const byId = new Map(display.marketRows.map((one) => [one.id, one]));
    expect(byId.get('delivery')).toMatchObject({ state: 'inactive', actions: ['uninstall'] });
    expect(byId.get('inventory')).toMatchObject({
      state: 'checking',
      stateToken: 'checking',
    });
    expect(byId.get('gadget')).toMatchObject({
      state: 'installed',
      label: 'Gadget',
      titleKey: 'gadget.cardTitle',
    });
    expect(display.terminal.get('unit:delivery')).toBe('restart-required');
  });

  it('pinned 行也受 terminal 的 removed 过滤，不把已删的行留在名单里', () => {
    const display = deriveMarketDisplay({
      snapshot: snapshot({
        activity: [
          {
            requestId: 'req-remove',
            target: 'unit:delivery',
            kind: 'removing',
            status: 'succeeded',
            landing: 'removal',
            startedAt: 0,
            result: 'removed',
          },
        ],
      }),
      facts: { clientSessionStartedAt: 0 },
      rows: [],
      pinned: row({ version: { installed: '1.0.0' } }),
    });
    expect(display.marketRows).toEqual([]);
    expect(display.terminal.get('unit:delivery')).toBe('removed');
  });

  it('目录行才吃 pending / pinned；自身、已装、插件行按原顺序接在后面', () => {
    const display = deriveMarketDisplay({
      snapshot: snapshot(),
      facts: { clientSessionStartedAt: 0, pending: removal },
      rows: [row({ id: 'delivery', state: 'unknown' })],
      self: row({ id: 'workbench', kind: 'workbench', state: 'installed' }),
      installedList: [row({ id: 'installed', state: 'installed' })],
      pluginList: [row({ id: 'plugin', kind: 'plugin', state: 'installed' })],
      pinned: row({ state: 'outdated' }),
      removing: 'gadget',
      names: new Map(),
    });
    expect(display.marketRows.map((one) => one.id)).toEqual([
      'workbench',
      'delivery',
      'gadget',
      'installed',
      'plugin',
    ]);
    expect(display.marketRows.find((one) => one.id === 'delivery')?.state).toBe('outdated');
  });

  it('★ 失败行的重试动作与进行中行同一个判定：updating-deps 指向模块时是 update', () => {
    const display = deriveMarketDisplay({
      snapshot: snapshot({
        activity: [
          {
            requestId: 'req-deps',
            target: 'unit:delivery',
            kind: 'updating-deps',
            status: 'failed',
            landing: 'dependency',
            startedAt: 0,
          },
        ],
      }),
      facts: { clientSessionStartedAt: 0 },
      rows: [],
    });
    expect(display.failures.map((one) => one.retry)).toEqual(['update']);
  });

  it('★ spec 活动按解析出的包名归属：@acme/a 的行不接 @acme/ab 的进度', () => {
    const activity = [
      {
        requestId: 'req-ab',
        target: 'spec:@acme/ab@1.2.0',
        kind: 'updating',
        status: 'working',
        landing: 'roster',
        startedAt: 5,
      },
    ] as const;
    const prefix = deriveMarketDisplay({
      snapshot: snapshot({ activity: [...activity] }),
      facts: { clientSessionStartedAt: 0 },
      rows: [row({ id: 'a', pkg: '@acme/a', state: 'outdated' })],
    });
    expect(prefix.progress.has('unit:a')).toBe(false);
    const own = deriveMarketDisplay({
      snapshot: snapshot({ activity: [...activity] }),
      facts: { clientSessionStartedAt: 0 },
      rows: [row({ id: 'ab', pkg: '@acme/ab', state: 'outdated' })],
    });
    expect(own.progress.has('unit:ab')).toBe(true);
  });
});
