import { describe, expect, it } from 'vitest';
import {
  MARKET_BADGE_KEY,
  MARKET_FIX_KEY,
  MARKET_NOTICE_KEY,
  MARKET_STATUS_KEY,
  marketBadge,
  marketBlockedOf,
  marketStatus,
  type MarketDecision,
  type MarketFacts,
} from '../market-status.js';
import type { NeedState, UnitCapability } from '../../contract/unit/unit-capability.js';
import { en } from '../../i18n/en.js';
import { zh } from '../../i18n/zh.js';

const need = (over: Partial<NeedState> = {}): NeedState => ({
  id: 'n',
  kind: 'extension',
  name: 'grafana',
  status: 'ok',
  detail: '',
  ...over,
});

const capability = (over: Partial<UnitCapability> = {}): UnitCapability => ({
  unit: 'demo',
  status: 'ok',
  needs: [],
  ...over,
});

const facts = (over: Partial<MarketFacts> = {}): MarketFacts => ({
  unit: 'demo',
  capability: capability(),
  installed: '0.1.0',
  ...over,
});

const dictionaries = { zh, en } as const;

describe('被挡的副注带版本', () => {
  it('★ 要求工作台那一档：副注写清要求哪版、当前哪版', () => {
    const decision = marketStatus(
      facts({
        latest: '0.2.0',
        blocked: marketBlockedOf({ kind: 'needs-workbench', requirements: { 'engines.dsh': '1.6' }, runtimeVersion: '1.5.6' }),
      }),
    );

    expect(decision.notices).toEqual(['version-needs-workbench-version']);
    expect(decision.noticeParams).toEqual({ version: '1.6', runtime: '1.5.6' });
  });

  it('拿不到版本时退回不带版本的那句', () => {
    const decision = marketStatus(facts({ latest: '0.2.0', blocked: marketBlockedOf({ kind: 'needs-workbench' }) }));

    expect(decision.notices).toEqual(['version-needs-workbench']);
    expect(decision.noticeParams).toBeUndefined();
  });
});

describe('已装版自己的 core peer 不满足', () => {
  const installedBlocked = marketBlockedOf({
    kind: 'needs-workbench',
    requirements: { '@dsh-workbench/core': '^1.6.0' },
    runtimeVersion: '1.5.6',
  });

  it('★ 仍是已安装（不拿走能用的模块），黄档 + 带版本副注，不给按钮', () => {
    const decision = marketStatus(facts({ installedBlocked }));

    expect(decision).toMatchObject({ level: 'attention', status: 'installed', fix: { action: 'none' } });
    expect(decision.notices).toEqual(['version-needs-workbench-version']);
    expect(decision.noticeParams).toEqual({ version: '1.6.0', runtime: '1.5.6' });
  });

  it('有新版时仍先给「有新版本」：更新是更该先做的事', () => {
    const decision = marketStatus(facts({ latest: '0.2.0', installedBlocked }));

    expect(decision).toMatchObject({ level: 'attention', status: 'update-available', fix: { action: 'update' } });
  });

  it('侧栏徽标说「需更新工作台」，不说「有新版本」——这行没有新版本', () => {
    const decision = marketStatus(facts({ installedBlocked }));
    expect(marketBadge([decision])).toMatchObject({ tone: 'warning', badge: 'workbench-update' });
  });
});

describe('模块结论：一份事实只算一次', () => {
  it('能用', () => {
    expect(marketStatus(facts())).toEqual({
      level: 'usable',
      status: 'installed',
      notices: [],
      fix: { action: 'none' },
    });
  });

  it('有新版 → 黄、状态词「有新版本」、更新', () => {
    const decision = marketStatus(facts({ latest: '0.2.0' }));
    expect(decision).toMatchObject({ level: 'attention', status: 'update-available', notices: [] });
    expect(decision.fix.action).toBe('update');
    expect(MARKET_STATUS_KEY['update-available']).toBe('panels.market.moduleOutdated');
  });

  it('只有依赖旧 → 黄、状态词「依赖有新版本」、更新依赖', () => {
    const decision = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', command: 'opencli plugin update grafana' })],
        }),
      }),
    );
    expect(decision).toMatchObject({ level: 'attention', status: 'deps-newer', notices: [] });
    expect(decision.fix).toEqual({ action: 'update-dep', command: 'opencli plugin update grafana' });
  });

  it('★ 可选依赖缺了 + 必装依赖旧 → 仍是「依赖有新版本」，不是不可用', () => {
    const command = 'pnpm add --dir ... opencli-workflow@1.1.31';
    const decision = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [
            need({
              id: 'lib:opencli-workflow',
              kind: 'lib',
              name: 'opencli-workflow',
              status: 'outdated',
              command,
            }),
            need({
              id: 'env:DSH_WORKBENCH_CMDB_ENTERPRISE',
              kind: 'env',
              name: 'DSH_WORKBENCH_CMDB_ENTERPRISE',
              status: 'missing',
              required: false,
            }),
          ],
        }),
      }),
    );

    expect(decision).toMatchObject({ level: 'attention', status: 'deps-newer', notices: [] });
    expect(decision.fix).toEqual({ action: 'update-dep', command });
  });

  it('没有可选标记时，缺的必装依赖仍算不可用', () => {
    const decision = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [
            need({ id: 'lib:opencli-workflow', kind: 'lib', status: 'outdated', command: 'x' }),
            need({ id: 'env:X', kind: 'env', status: 'missing' }),
          ],
        }),
      }),
    );

    expect(decision).toMatchObject({ level: 'unusable', status: 'unavailable', notices: ['missing-command'] });
  });

  it('新版被挡：三种原因各有副注，都不给按钮', () => {
    for (const [blocked, notice] of [
      [{ kind: 'needs-workbench' }, 'version-needs-workbench'],
      [{ kind: 'incompatible', requirement: '>=1.6', runtime: '1.5.6' }, 'version-needs-host'],
      [{ kind: 'unverified' }, 'version-unverified'],
    ] as const) {
      const decision = marketStatus(facts({ latest: '0.2.0', blocked }));
      expect(decision).toMatchObject({ level: 'attention', status: 'update-available', fix: { action: 'none' } });
      expect(decision.notices).toEqual([notice]);
    }
    expect(
      marketStatus(facts({ latest: '0.2.0', blocked: { kind: 'incompatible', requirement: '>=1.6', runtime: '1.5.6' } }))
        .noticeParams,
    ).toEqual({ version: '>=1.6', runtime: '1.5.6' });
  });

  it('缺命令：有可执行命令走 update-dep，没有就走 ask-agent', () => {
    const withCommand = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', missing: ['run'], command: 'opencli plugin update grafana' })],
        }),
      }),
    );
    expect(withCommand).toMatchObject({ level: 'unusable', status: 'unavailable', notices: ['missing-command'] });
    expect(withCommand.fix).toEqual({ action: 'update-dep', command: 'opencli plugin update grafana' });

    const bare = marketStatus(
      facts({ capability: capability({ status: 'outdated', needs: [need({ status: 'outdated', missing: ['run'] })] }) }),
    );
    expect(bare.notices).toEqual(['missing-command']);
    expect(bare.fix).toEqual({ action: 'ask-agent' });
  });

  it('依赖没装 → 安装依赖', () => {
    const decision = marketStatus(facts({ capability: capability({ status: 'missing' }) }));
    expect(decision).toMatchObject({ level: 'unusable', status: 'unavailable', notices: ['missing-dep'] });
    expect(decision.fix.action).toBe('install-dep');
  });

  it('★ 共用依赖装了但版本不匹配 → 版本不匹配 + 更新依赖（不是「缺依赖 + 安装依赖」）', () => {
    const decision = marketStatus(
      facts({
        installed: '1.2.6',
        capability: capability({
          status: 'missing',
          needs: [
            need({
              status: 'unsatisfied',
              kind: 'lib',
              name: 'opencli-workflow',
              command: 'npm i --prefix ... opencli-workflow@^1.1.35',
            }),
          ],
        }),
      }),
    );

    expect(decision).toMatchObject({ status: 'deps-mismatch', notices: [] });
    expect(decision.fix).toEqual({
      action: 'update-dep',
      command: 'npm i --prefix ... opencli-workflow@^1.1.35',
    });
  });

  it('无法启动：有包名重新安装，没有包名交给 agent，都不挂副注', () => {
    const withPkg = marketStatus(facts({ capability: capability({ status: 'failed' }), pkg: '@x/demo', spec: '@x/demo@0.1.3' }));
    expect(withPkg).toMatchObject({ level: 'unusable', status: 'mount-failed', notices: [] });
    expect(withPkg.fix).toEqual({ action: 'reinstall', spec: '@x/demo@0.1.3', pkg: '@x/demo' });

    const bare = marketStatus(facts({ capability: capability({ status: 'failed' }) }));
    expect(bare).toMatchObject({ level: 'unusable', status: 'mount-failed', notices: [] });
    expect(bare.fix.action).toBe('ask-agent');
  });

  it('未加载：有没有包名都只交给 agent（重装救不了）', () => {
    const withPkg = marketStatus(facts({ refused: true, pkg: '@x/demo' }));
    expect(withPkg).toMatchObject({ level: 'unusable', status: 'not-loaded', notices: [] });
    expect(withPkg.fix).toEqual({ action: 'ask-agent', pkg: '@x/demo' });

    const bare = marketStatus(facts({ refused: true }));
    expect(bare).toMatchObject({ level: 'unusable', status: 'not-loaded', notices: [] });
    expect(bare.fix.action).toBe('ask-agent');
  });

  it('已卸载 → 只给「安装」', () => {
    const decision = marketStatus(facts({ released: true, spec: '@x/demo@0.1.0', pkg: '@x/demo' }));
    expect(decision).toMatchObject({ level: 'absent', status: 'removed', notices: [] });
    expect(decision.fix).toEqual({ action: 'install', spec: '@x/demo@0.1.0', pkg: '@x/demo' });
  });

  it('没探到 / 正在检测 → 不报错', () => {
    expect(marketStatus(facts({ capability: null }))).toMatchObject({ level: 'unknown', status: 'checking' });
    expect(marketStatus(facts({ capability: undefined, installed: undefined }))).toMatchObject({
      level: 'unknown',
      status: 'checking',
    });
    expect(marketStatus(facts({ capability: capability({ status: 'unchecked' }) })).status).toBe('checking');
  });

  it('运行时对不上 → 更新工作台', () => {
    const decision = marketStatus(
      facts({ capability: capability({ status: 'unsupported' }), workbench: { pkg: '@dsh-workbench/core' } }),
    );
    expect(decision).toMatchObject({ level: 'unusable', status: 'unavailable', notices: [] });
    expect(decision.fix).toEqual({ action: 'update-workbench', target: '@dsh-workbench/core' });
  });

  it('工作台：有新版给更新，重启会回退带上磁盘版本', () => {
    const newer = marketStatus(facts({ isWorkbench: true, latest: '1.5.7' }));
    expect(newer).toMatchObject({ level: 'attention', status: 'update-available' });
    expect(newer.fix.action).toBe('none');

    const rollback = marketStatus(facts({ isWorkbench: true, installed: '1.5.5', workbench: { diskOlder: true } }));
    expect(rollback).toMatchObject({ level: 'attention', status: 'restart-pending', notices: ['restart-rollback'] });
    expect(rollback.noticeParams).toEqual({ version: '1.5.5' });
  });

  it('待重启 / 待迁移 / 工作台坏了', () => {
    expect(marketStatus(facts({ isWorkbench: true, workbench: { pendingRestart: true } }))).toMatchObject({
      level: 'attention',
      status: 'restart-pending',
    });
    expect(marketStatus(facts({ isWorkbench: true, followUp: true }))).toMatchObject({
      level: 'attention',
      status: 'migration-pending',
      fix: { action: 'migrate' },
    });
    expect(marketStatus(facts({ isWorkbench: true, workbench: { broken: true } }))).toMatchObject({
      level: 'unusable',
      status: 'mount-failed',
    });
  });

  it('工作台的状态不影响模块行', () => {
    for (const workbench of [
      { broken: true },
      { diskOlder: true, latest: '9.9.9', pkg: '@w/core' },
      { pendingRestart: true },
    ] as const) {
      expect(marketStatus(facts({ workbench }))).toMatchObject({ level: 'usable', status: 'installed' });
    }
    expect(marketStatus(facts({ followUp: true }))).toMatchObject({ level: 'usable', status: 'installed' });
  });

  it('每行最多给一条副注', () => {
    const cases = [
      facts({ latest: '0.2.0' }),
      facts({ capability: capability({ status: 'failed' }), pkg: '@x/d', latest: '0.2.0' }),
      facts({ latest: '0.2.0', blocked: { kind: 'unverified' } }),
      facts({ capability: capability({ status: 'outdated', needs: [need({ status: 'outdated', missing: ['run'] })] }) }),
    ];
    for (const item of cases) expect(marketStatus(item).notices.length).toBeLessThanOrEqual(1);
  });
});

describe('侧栏徽标：红给更新救不了的，黄给更新能修的', () => {
  const broken = (unit: string): MarketDecision =>
    marketStatus({ unit, capability: capability({ unit, status: 'failed' }), pkg: `@p/${unit}` });

  it('更新救不了的不可用 → 红「模块异常」，多个带数量', () => {
    const one = marketStatus(facts({ capability: capability({ status: 'missing' }) }));
    expect(marketBadge([one])).toEqual({ tone: 'danger', badge: 'modules-problem' });
    expect(marketBadge([broken('a'), broken('b')])).toMatchObject({ badge: 'modules-problem', count: 2 });
  });

  it('更新能修的不可用 → 黄「需要更新」，不并进红色', () => {
    const fixable = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', missing: ['run'], command: 'opencli plugin update x' })],
        }),
      }),
    );
    expect(marketBadge([fixable])).toMatchObject({ tone: 'warning', badge: 'need-update' });
    expect(marketBadge([fixable, broken('a')])).toMatchObject({ tone: 'danger', badge: 'modules-problem' });

    const stuck = marketStatus(
      facts({ capability: capability({ status: 'outdated', needs: [need({ status: 'outdated', missing: ['run'] })] }) }),
    );
    expect(marketBadge([stuck])).toMatchObject({ tone: 'danger', badge: 'modules-problem' });
  });

  it('被挡的新版也算「有新版本」', () => {
    const blocked = marketStatus(facts({ latest: '0.2.0', blocked: { kind: 'needs-workbench' } }));
    expect(marketBadge([blocked])).toMatchObject({ tone: 'warning', badge: 'updates' });
    const deps = marketStatus(
      facts({ capability: capability({ status: 'outdated', needs: [need({ status: 'outdated' })] }) }),
    );
    expect(marketBadge([deps])).toMatchObject({ badge: 'updates' });
  });

  it('工作台磁盘旧 → 「需更新工作台」，压过「有新版本」', () => {
    const update = marketStatus(facts({ latest: '0.2.0' }));
    expect(marketBadge([update], { workbenchDiskOlder: true })).toMatchObject({
      tone: 'warning',
      badge: 'workbench-update',
    });
  });

  it('没有可提醒的事 → 不给徽标', () => {
    expect(marketBadge([marketStatus(facts())])).toBeNull();
    expect(marketBadge([], { workbenchBroken: true })).toEqual({ tone: 'danger', badge: 'workbench-problem' });
  });
});

describe('词表：每个键在两种语言里都有', () => {
  it('状态 / 副注 / 按钮 / 徽标的文案键都齐', () => {
    const keys = [
      ...Object.values(MARKET_STATUS_KEY),
      ...Object.values(MARKET_NOTICE_KEY),
      ...Object.values(MARKET_FIX_KEY).filter((key) => key !== ''),
      ...Object.values(MARKET_BADGE_KEY),
    ];
    for (const dictionary of Object.values(dictionaries)) {
      const present = new Set(Object.keys(dictionary));
      for (const key of keys) expect(present.has(key)).toBe(true);
    }
  });
});
