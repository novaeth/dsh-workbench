import { describe, expect, it } from 'vitest';
import type { ActivityEntry, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ClientFacts } from '../../market/market-rows/market-display';
import { deriveMarketDisplay } from '../../market/market-rows/market-display';
import type { MarketRow, MarketState } from '../../market/market-rows/market-row-types';
import { rowOf } from '../../market/__tests__/row-fixture';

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

function row(id: string, patch: Partial<Parameters<typeof rowOf>[0]> = {}): MarketRow {
  return rowOf({ id, ...patch });
}

const badgeOf = (rows: readonly MarketRow[], activity: readonly ActivityEntry[] = []): ReturnType<typeof deriveMarketDisplay>['badge'] =>
  deriveMarketDisplay({ snapshot: snapshot(activity), facts: client, rows: rows }).badge;

const working = (target: string): ActivityEntry => ({
  requestId: 'r1',
  target,
  kind: 'installing',
  status: 'working',
  landing: 'roster',
  startedAt: 10,
});

const state = (level: MarketRow['level'], value: MarketState): Partial<Parameters<typeof rowOf>[0]> => ({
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

  it('★ dsh 不兼容、但新版兼容：更新能修 → 黄「需要更新」', () => {
    expect(
      badgeOf([row('coding-missions', { ...state('unusable', 'blocked'), updateFix: true })]),
    ).toMatchObject({ labelKey: 'panels.market.needUpdate', tone: 'warning' });
  });

  it('★ dsh 不兼容、没有兼容新版：更新救不了 → 红「模块异常」', () => {
    expect(
      badgeOf([row('coding-missions', { ...state('unusable', 'blocked') })]),
    ).toMatchObject({ labelKey: 'panels.market.hasProblem', tone: 'danger' });
  });

  it('★ 被拒绝加载（未加载）也在行里 → 红「模块异常」', () => {
    expect(
      badgeOf([row('zd', { state: 'unusable', stateToken: 'notLoaded', askAgent: true })]),
    ).toMatchObject({ labelKey: 'panels.market.hasProblem', tone: 'danger' });
  });

  it('★ 工作台自己坏了 → 红「工作台异常」压过模块异常', () => {
    const broken = row('workbench:self', {
      kind: 'workbench',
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

  it('还没结论（读没回来 / 读失败）→ 不亮徽标', () => {
    expect(badgeOf([row('a', { state: 'unchecked' })])).toBeNull();
    expect(badgeOf([row('a', { state: 'unknown' })])).toBeNull();
  });

  it('★ 动作确认耗尽（unconfirmed）→ 黄「状态未知」，行上带确认重试', () => {
    const unconfirmed: ActivityEntry = {
      requestId: 'r1',
      target: 'unit:a',
      kind: 'installing',
      status: 'unconfirmed',
      landing: 'roster',
      startedAt: 10,
    };
    const display = deriveMarketDisplay({ snapshot: snapshot([unconfirmed]), facts: client, rows: [row('a', { state: 'unknown' })] });
    expect(display.badge).toMatchObject({ labelKey: 'panels.market.unchecked', tone: 'warning' });
    expect(display.marketRows[0]?.signals).toContain('retry');
  });

  it('进行中的行不算异常，也不落「状态未知」', () => {
    expect(badgeOf([row('a', state('unusable', 'missing'))], [working('unit:a')])).toBeNull();
    expect(badgeOf([row('a', { state: 'unknown' })], [working('unit:a')])).toBeNull();
  });

  it('有新版本 → 黄「有新版本」；已卸载不算', () => {
    expect(badgeOf([row('a', { state: 'outdated' })])).toMatchObject({
      labelKey: 'panels.market.hasNew',
    });
    expect(badgeOf([row('a', { state: 'missing', stateToken: 'removed' })])).toBeNull();
  });

  it('★ 待重启 + 旧数据待迁移并存 → 「重启后生效」优先（重启后生效压过旧数据待迁移）', () => {
    const workbench = row('workbench:self', {
      kind: 'workbench',
      state: 'pending-restart',
      followUp: { id: 'data-root-migration', kind: 'data-migration', hard: false },
    });

    expect(badgeOf([workbench])).toMatchObject({
      labelKey: 'panels.market.pendingRestart',
      tone: 'warning',
    });
  });

  it('★ 待重启压过需重装：只显示第一个命中的提醒', () => {
    const workbench = row('workbench:self', { kind: 'workbench', state: 'pending-restart' });
    const mismatch = row('a', { stateToken: 'pluginVersionMismatch' });

    expect(badgeOf([mismatch, workbench])).toMatchObject({
      labelKey: 'panels.market.pendingRestart',
    });
  });

  it('★ 已装版要求更高工作台 → 黄「需更新工作台」', () => {
    expect(
      badgeOf([
        row('a', {
          notice: 'version-needs-workbench-version',
          noticeKey: 'panels.market.notice.needsWorkbenchVersion',
          noticeParams: { version: '1.6', runtime: '1.5.6' },
          state: 'installed',
        }),
      ]),
    ).toMatchObject({ labelKey: 'panels.market.workbenchNeedsUpdate', tone: 'warning' });
  });
});
