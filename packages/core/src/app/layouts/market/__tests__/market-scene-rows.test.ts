import { describe, expect, it } from 'vitest';
import type { NeedState, UnitCapability, UnitManifest } from '@dsh-workbench/shared';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../rightbar/market-rows/market-display';
import type { ClientFacts } from '../../rightbar/market-rows/market-display';
import { marketSceneRowsOf } from '../market/market-scene-rows';

const client: ClientFacts = { clientSessionStartedAt: 0 };

const manifest = (id: string): UnitManifest => ({
  id,
  titleKey: id,
  card: { order: 0 },
  tools: [],
  host: { inject: [] },
});

const lib = (name: string, status: NeedState['status']): NeedState => ({
  id: `lib:${name}`,
  kind: 'lib',
  name,
  status,
  detail: '',
});

const capability = (unit: string, status: UnitCapability['status'], needs: readonly NeedState[] = []): UnitCapability => ({
  unit,
  status,
  needs,
});

describe('市场行只有一份来源', () => {
  it('★ 缺依赖的已装模块：行说「不可用」、level 是 unusable，徽标就能红', () => {
    const scene = marketSceneRowsOf({
      manifests: [manifest('argocd')],
      installable: new Set(['argocd']),
      capabilities: { argocd: capability('argocd', 'missing', [lib('kube', 'missing')]) },
      updates: { argocd: { installed: '1.2.1', pkg: '@p/argocd' } },
      installed: [{ unit: 'argocd', pkg: '@p/argocd', installed: '1.2.1', local: true }],
      refusals: [],
    });
    expect(scene.rows.find((row) => row.id === 'argocd')).toMatchObject({
      state: 'missing',
      level: 'unusable',
      version: { installed: '1.2.1' },
    });
    expect(
      deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: client, rows: [...scene.rows, ...scene.installedList] }).badge,
    ).toMatchObject({ labelKey: 'panels.market.hasProblem', tone: 'danger' });
  });

  it('★ 被拒绝加载的模块也进这份行：页面看得见，徽标才看得见', () => {
    const scene = marketSceneRowsOf({
      manifests: [],
      capabilities: {},
      refusals: [{ unit: 'zd', kind: 'withdrawn', reasons: ['manifest 被撤回'] }],
    });
    expect(scene.installedList.find((row) => row.id === 'zd')).toMatchObject({
      state: 'unusable',
      stateKey: 'panels.market.notLoaded',
    });
    expect(
      deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: client, rows: [...scene.rows, ...scene.installedList] }).badge,
    ).toMatchObject({ labelKey: 'panels.market.hasProblem' });
  });

  it('客户端清单里没有的已装模块也不丢：靠已装清单补行', () => {
    const scene = marketSceneRowsOf({
      manifests: [],
      capabilities: null,
      installed: [{ unit: 'cmdb', pkg: '@p/cmdb', installed: '1.1.14' }],
    });
    expect(scene.installedList.map((row) => row.id)).toEqual(['cmdb']);
  });

  it('★ 卸载的释放标记先到、已装清单还没刷新：不再画出一行「已卸载」', () => {
    const scene = marketSceneRowsOf({
      manifests: [],
      capabilities: { cmdb: { ...capability('cmdb', 'missing'), released: true } },
      installed: [{ unit: 'cmdb', pkg: '@p/cmdb', installed: '1.1.14' }],
    });
    expect(scene.installedList).toEqual([]);
  });

  it('已经出过行的模块不重复进拒绝行', () => {
    const scene = marketSceneRowsOf({
      manifests: [manifest('zd')],
      installable: new Set(['zd']),
      capabilities: { zd: capability('zd', 'ok') },
      updates: { zd: { installed: '0.1.3', pkg: '@p/zd' } },
      installed: [{ unit: 'zd', pkg: '@p/zd', installed: '0.1.3' }],
      refusals: [{ unit: 'zd', kind: 'withdrawn', reasons: ['manifest 被撤回'] }],
    });
    expect(scene.installedList.map((row) => row.id)).not.toContain('zd');
  });

  it('能力还没结论 → 行是「状态未知」，徽标也只到那一档', () => {
    const scene = marketSceneRowsOf({
      manifests: [manifest('zd')],
      installable: new Set(['zd']),
      capabilities: { zd: capability('zd', 'unchecked') },
      updates: { zd: { installed: '0.1.3', pkg: '@p/zd' } },
      installed: [{ unit: 'zd', pkg: '@p/zd', installed: '0.1.3' }],
    });
    expect(scene.rows[0]).toMatchObject({ state: 'unchecked' });
    expect(
      deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: client, rows: [...scene.rows, ...scene.installedList] }).badge,
    ).toBeNull();
  });
});
