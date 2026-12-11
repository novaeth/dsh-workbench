import { describe, expect, it } from 'vitest';
import type { ActivityEntry, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ClientFacts } from '../market-display';
import { buildMarketDisplay } from '../market-display';
import type { MarketRow } from '../market-row-types';
import type { MarketState } from '../market-row-types';

const client: ClientFacts = { clientSessionStartedAt: 0 };

const snapshot = (activity: readonly ActivityEntry[] = []): MarketSnapshot => ({
  revision: 1,
  epoch: 'e1',
  serverNow: 100,
  facts: {
    installed: [],
    versions: [],
    plugins: [],
    workbenchVersion: null,
    selfUpdate: null,
    capabilities: null,
  },
  activity,
  reads: [],
  restartRequired: [],
});

function row(id: string, patch: Partial<MarketRow> = {}): MarketRow {
  return {
    id,
    titleKey: id,
    state: 'installed',
    canInstall: false,
    canUpdate: false,
    canUninstall: false,
    ...patch,
  };
}

const badgeOf = (rows: readonly MarketRow[], activity: readonly ActivityEntry[] = []): ReturnType<typeof buildMarketDisplay>['badge'] =>
  buildMarketDisplay(snapshot(activity), client, rows).badge;

const working = (target: string): ActivityEntry => ({
  requestId: 'r1',
  target,
  kind: 'installing',
  status: 'working',
  landing: 'roster',
  startedAt: 10,
});

const state = (level: MarketRow['level'], value: MarketState): Partial<MarketRow> => ({
  state: value,
  ...(level === undefined ? {} : { level }),
});

describe('侧栏徽标：能不能用 / 该不该红', () => {
  it('缺依赖且版本已知 → 红「模块异常」', () => {
    expect(
      badgeOf([
        row('argocd', { ...state('unusable', 'missing'), version: { installed: '1.2.1' }, noticeKey: 'panels.market.notice.missingDep' }),
      ]),
    ).toMatchObject({ labelKey: 'panels.market.hasProblem', tone: 'danger' });
  });

  it('★ 缺命令、宿主没给可执行命令 → 红「模块异常」，不是黄「有新版本」', () => {
    expect(
      badgeOf([row('cmdb', { ...state('unusable', 'needs-update'), version: { installed: '1.1.14' } })]),
    ).toMatchObject({ labelKey: 'panels.market.hasProblem', tone: 'danger' });
  });

  it('缺命令但有可执行命令（更新能修）→ 黄「需要更新」', () => {
    expect(
      badgeOf([row('cmdb', { ...state('unusable', 'needs-update'), updateFix: true })]),
    ).toMatchObject({ labelKey: 'panels.market.needUpdate', tone: 'warning' });
  });

  it('★ 被拒绝加载（未加载）也在行里 → 红「模块异常」', () => {
    expect(
      badgeOf([row('zd', { state: 'unusable', stateKey: 'panels.market.notLoaded', askAgent: true })]),
    ).toMatchObject({ labelKey: 'panels.market.hasProblem', tone: 'danger' });
  });

  it('★ 工作台自己坏了 → 红「工作台异常」压过模块异常', () => {
    const broken = row('workbench:self', {
      workbench: true,
      broken: true,
      state: 'broken',
      problem: { kind: 'workbench-broken' },
    });
    expect(badgeOf([broken, row('cmdb', state('unusable', 'missing'))])).toMatchObject({
      labelKey: 'panels.market.workbenchProblem',
      tone: 'danger',
    });
  });

  it('★ 两个更新救不了的 → 「模块异常 · 2」', () => {
    expect(
      badgeOf([
        row('a', state('unusable', 'missing')),
        row('b', state('unusable', 'needs-update')),
      ]),
    ).toMatchObject({
      labelKey: 'panels.market.hasProblemCount',
      tone: 'danger',
      params: { count: 2 },
    });
  });

  it('红压黄：一行红 + 一行状态未知 → 还是红', () => {
    expect(
      badgeOf([row('a', state('unusable', 'missing')), row('b', { state: 'unchecked' })]),
    ).toMatchObject({ labelKey: 'panels.market.hasProblem' });
  });

  it('还没结论 → 黄「状态未知」', () => {
    expect(badgeOf([row('a', { state: 'unchecked' })])).toMatchObject({
      labelKey: 'panels.market.unchecked',
      tone: 'warning',
    });
  });

  it('进行中的行不算异常，也不落「状态未知」', () => {
    expect(badgeOf([row('a', state('unusable', 'missing'))], [working('unit:a')])).toBeNull();
    expect(badgeOf([row('a', { state: 'unknown' })], [working('unit:a')])).toBeNull();
  });

  it('有新版本 → 黄「有新版本」；已卸载不算', () => {
    expect(badgeOf([row('a', { state: 'outdated' })])).toMatchObject({
      labelKey: 'panels.market.hasNew',
    });
    expect(badgeOf([row('a', { state: 'missing', stateKey: 'panels.market.removed' })])).toBeNull();
  });

  it('★ 已装版要求更高工作台 → 黄「需更新工作台」', () => {
    expect(
      badgeOf([
        row('a', {
          noticeKey: 'panels.market.notice.needsWorkbenchVersion',
          noticeParams: { version: '1.6', runtime: '1.5.6' },
          state: 'installed',
        }),
      ]),
    ).toMatchObject({ labelKey: 'panels.market.workbenchNeedsUpdate', tone: 'warning' });
  });
});
