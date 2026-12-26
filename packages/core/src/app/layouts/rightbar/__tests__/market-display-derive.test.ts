import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../market-rows/market-display';
import type { MarketRow } from '../market-rows/market-row-types';
import type { Pending } from '../market-rows/market-view-text';

const row = (over: Partial<MarketRow> = {}): MarketRow => ({
  id: 'delivery',
  titleKey: 'delivery.cardTitle',
  state: 'outdated',
  canInstall: false,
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
      facts: { clientSessionStartedAt: 0, checking: true },
      rows: [row({ state: 'unknown' }), row({ id: 'inventory', state: 'unknown' })],
      pending: removal,
      removing: 'gadget',
      pinned: row({ state: 'outdated', version: { installed: '1.0.0' } }),
      names: new Map([['gadget', '小工具']]),
    });
    const byId = new Map(display.marketRows.map((one) => [one.id, one]));
    expect(byId.get('delivery')).toMatchObject({ state: 'inactive', canUpdate: false });
    expect(byId.get('inventory')).toMatchObject({
      state: 'checking',
      stateKey: 'panels.market.checking',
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

  it('界面不再自己做第二遍 pending / pinned 行覆盖', () => {
    const view = readFileSync(
      new URL('../market-sections/MarketView.tsx', import.meta.url),
      'utf8',
    );
    expect(view).not.toContain('withPinnedRow(');
    expect(view).not.toContain('pendingRowOf(');
    expect(view).toContain('display.marketRows');
  });
});
