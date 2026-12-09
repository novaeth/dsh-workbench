import { describe, expect, it } from 'vitest';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { UnitManifest } from '@dsh-workbench/shared';
import { buildMarketDisplay, emptyMarketSnapshot } from '../../rightbar/market-display';
import type { ClientFacts } from '../../rightbar/market-display';
import { entryRowsOf } from '../entry-rows';

const client: ClientFacts = { clientSessionStartedAt: 0 };

const manifest = (id: string): UnitManifest => ({
  id,
  titleKey: id,
  card: { order: 0 },
  tools: [],
  host: { inject: [] },
});

const facts = (): MarketSnapshotFacts => ({
  installed: [],
  versions: [],
  plugins: [],
  workbenchVersion: { pkg: '@dsh-workbench/core', installed: '1.6.5' },
  selfUpdate: null,
  capabilities: null,
});

describe('入口徽标读的行', () => {
  it('★ 工作台自己出了新版：徽标要亮「有新版本」（入口只读装了什么 = 永远不亮）', () => {
    const rows = entryRowsOf([], facts(), {
      modules: null,
      workbench: { pkg: '@dsh-workbench/core', installed: '1.6.5', latest: '1.6.6' },
      selfUpdate: null,
    });
    const display = buildMarketDisplay(emptyMarketSnapshot(), client, rows);
    expect(display.self?.state).toBe('outdated');
    expect(display.badge?.labelKey).toBe('panels.market.hasNew');
  });

  it('模块出了新版也认：版本结论取共享的那份，不另存一份', () => {
    const withCapability = {
      ...facts(),
      capabilities: { zd: { unit: 'zd', status: 'ok' as const, needs: [] } },
    };
    const rows = entryRowsOf([manifest('zd')], withCapability, {
      modules: [{ unit: 'zd', pkg: '@p/zd', installed: '0.1.3', latest: '0.1.4' }],
      workbench: null,
      selfUpdate: null,
    });
    const display = buildMarketDisplay(emptyMarketSnapshot(), client, rows);
    expect(display.badge?.labelKey).toBe('panels.market.hasNew');
  });

  it('★ 共享版本读成空数组：同样退回市场事实（桌面档读空了也要亮）', () => {
    const withVersions = {
      ...facts(),
      versions: [{ unit: 'zd', pkg: '@p/zd', installed: '0.1.3', latest: '0.1.4' }],
      capabilities: { zd: { unit: 'zd', status: 'ok' as const, needs: [] } },
    };
    const rows = entryRowsOf([], withVersions, { modules: [], workbench: null, selfUpdate: null });
    const display = buildMarketDisplay(emptyMarketSnapshot(), client, rows);
    expect(rows.map((row) => row.id)).toContain('zd');
    expect(display.badge?.labelKey).toBe('panels.market.hasNew');
  });

  it('共享的版本还没读到：退回市场事实，别把已装当成新版', () => {
    const rows = entryRowsOf([], facts(), { modules: null, workbench: null, selfUpdate: null });
    const display = buildMarketDisplay(emptyMarketSnapshot(), client, rows);
    expect(display.badge).toBeNull();
  });
});
