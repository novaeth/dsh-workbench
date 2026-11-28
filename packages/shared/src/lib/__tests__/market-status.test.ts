import { describe, expect, it } from 'vitest';
import {
  MARKET_BADGE_KEY,
  MARKET_FIX_KEY,
  MARKET_MANUAL_KEY,
  MARKET_NOTICE_KEY,
  MARKET_STATUS_KEY,
  marketBadge,
  marketStatus,
  type MarketFacts,
} from '../market-status.js';
import type { NeedState, UnitCapability } from '../../contract/unit-capability.js';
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

describe('模块结论：一份事实只算一次', () => {
  it('能用', () => {
    expect(marketStatus(facts())).toEqual({
      level: 'usable',
      status: 'installed',
      notices: [],
      fix: { action: 'none' },
    });
  });

  it('能用 · 有新版 → 更新', () => {
    const decision = marketStatus(facts({ latest: '0.2.0' }));
    expect(decision.notices).toEqual(['new-version']);
    expect(decision.fix.action).toBe('update');
    expect(decision.level).toBe('usable');
  });

  it('能用 · 依赖有新版本 → 更新依赖（带命令）', () => {
    const decision = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', latest: '2.0.0', installed: '1.0.0', command: 'opencli plugin update grafana' })],
        }),
      }),
    );
    expect(decision.level).toBe('usable');
    expect(decision.notices).toEqual(['deps-newer']);
    expect(decision.fix).toEqual({ action: 'update-dep', command: 'opencli plugin update grafana' });
  });

  it('能用 · 可选依赖没装 → 不产生任何副注', () => {
    const decision = marketStatus(
      facts({ capability: capability({ status: 'degraded', needs: [need({ status: 'missing' })] }) }),
    );
    expect(decision).toMatchObject({ level: 'usable', status: 'installed', notices: [] });
    expect(decision.fix.action).toBe('none');
  });

  it('能用 · 新版需先更新工作台 → 副注 + 更新工作台（带目标）', () => {
    const decision = marketStatus(
      facts({
        latest: '0.3.0',
        blocked: { kind: 'needs-workbench' },
        workbench: { pkg: '@dsh-workbench/core', latest: '2.0.0' },
      }),
    );
    expect(decision.level).toBe('usable');
    expect(decision.notices).toEqual(['new-version-blocked']);
    expect(decision.fix).toEqual({ action: 'update-workbench', target: '@dsh-workbench/core' });
  });

  it('能用 · 新版不兼容 → 只说明，不给按钮', () => {
    const decision = marketStatus(facts({ latest: '0.3.0', blocked: { kind: 'incompatible' } }));
    expect(decision.notices).toEqual(['new-version-blocked']);
    expect(decision.fix.action).toBe('none');
  });

  it('能用 · 兼容性未验证 → 照常更新', () => {
    const decision = marketStatus(facts({ latest: '0.3.0', blocked: { kind: 'unverified' } }));
    expect(decision.notices).toEqual(['new-version']);
    expect(decision.fix.action).toBe('update');
  });

  it('不能用 · 缺命令（有可执行命令）→ 更新依赖', () => {
    const decision = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', missing: ['run'], command: 'opencli plugin update grafana' })],
        }),
      }),
    );
    expect(decision).toMatchObject({ level: 'unusable', status: 'unavailable' });
    expect(decision.notices).toEqual(['missing-command']);
    expect(decision.fix.action).toBe('update-dep');
  });

  it('不能用 · 缺命令（没有可执行命令）→ 交给 agent + 需手动', () => {
    const decision = marketStatus(
      facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', missing: ['run'] })],
        }),
      }),
    );
    expect(decision.fix.action).toBe('ask-agent');
    expect(decision.notices).toEqual(['missing-command']);
    expect(decision.manual).toBe(true);
  });

  it('不能用 · 依赖没装 → 安装依赖', () => {
    const decision = marketStatus(facts({ capability: capability({ status: 'missing' }) }));
    expect(decision).toMatchObject({ level: 'unusable', status: 'unavailable' });
    expect(decision.fix.action).toBe('install-dep');
    expect(decision.notices).toEqual(['missing-dep']);
  });

  it('不能用 · 无法启动（有包名）→ 重新安装', () => {
    const decision = marketStatus(facts({ capability: capability({ status: 'failed' }), pkg: '@x/demo', spec: '@x/demo@0.1.3' }));
    expect(decision).toMatchObject({ level: 'unusable', status: 'mount-failed' });
    expect(decision.fix).toEqual({ action: 'reinstall', spec: '@x/demo@0.1.3', pkg: '@x/demo' });
    expect(decision.notices).toEqual(['reinstallable']);
  });

  it('不能用 · 无法启动（没有包名）→ 交给 agent', () => {
    const decision = marketStatus(facts({ capability: capability({ status: 'failed' }) }));
    expect(decision.fix.action).toBe('ask-agent');
    expect(decision.notices).toEqual([]);
    expect(decision.manual).toBe(true);
  });

  it('不能用 · 未加载（有包名）→ 重新安装；没有包名 → 交给 agent', () => {
    expect(marketStatus(facts({ refused: true, pkg: '@x/demo' })).fix.action).toBe('reinstall');
    const bare = marketStatus(facts({ refused: true }));
    expect(bare.fix.action).toBe('ask-agent');
    expect(bare.status).toBe('not-loaded');
    expect(bare.manual).toBe(true);
  });

  it('已卸载 → 仍可用安装带回来', () => {
    const decision = marketStatus(facts({ released: true, spec: '@x/demo@0.1.0', pkg: '@x/demo' }));
    expect(decision).toMatchObject({ level: 'absent', status: 'removed', notices: [] });
    expect(decision.fix.action).toBe('reinstall');
  });

  it('没探到 / 正在检测 → 不报错', () => {
    expect(marketStatus(facts({ capability: null }))).toMatchObject({ level: 'unknown', status: 'checking' });
    expect(marketStatus(facts({ capability: undefined }))).toMatchObject({
      level: 'usable',
      status: 'installed',
    });
    expect(marketStatus(facts({ capability: undefined, installed: undefined }))).toMatchObject({
      level: 'unknown',
      status: 'checking',
    });
    expect(marketStatus(facts({ capability: capability({ status: 'unchecked' }) })).status).toBe('checking');
  });

  it('不能用 · 运行时对不上 → 更新工作台', () => {
    const decision = marketStatus(
      facts({ capability: capability({ status: 'unsupported' }), workbench: { pkg: '@dsh-workbench/core' } }),
    );
    expect(decision).toMatchObject({ level: 'unusable', status: 'unavailable' });
    expect(decision.fix).toEqual({ action: 'update-workbench', target: '@dsh-workbench/core' });
  });

  it('工作台磁盘版本旧 → 判断不了，先更新工作台', () => {
    const decision = marketStatus(
      facts({ workbench: { diskOlder: true, latest: '2.0.0', pkg: '@dsh-workbench/core' } }),
    );
    expect(decision).toMatchObject({ level: 'attention', status: 'cannot-tell' });
    expect(decision.notices).toEqual(['restart-rollback']);
    expect(decision.fix.action).toBe('update-workbench');
  });

  it('工作台磁盘版本旧且没有新版 → 只说明，不给按钮', () => {
    const decision = marketStatus(facts({ workbench: { diskOlder: true } }));
    expect(decision.notices).toEqual(['restart-rollback']);
    expect(decision.fix.action).toBe('none');
  });

  it('待重启 → 只给状态，不给按钮', () => {
    const decision = marketStatus(facts({ workbench: { pendingRestart: true } }));
    expect(decision).toMatchObject({ level: 'attention', status: 'restart-pending', notices: [] });
    expect(decision.fix.action).toBe('none');
  });

  it('待迁移 → 迁移', () => {
    const decision = marketStatus(facts({ followUp: true }));
    expect(decision).toMatchObject({ level: 'attention', status: 'migration-pending' });
    expect(decision.fix.action).toBe('migrate');
  });

  it('工作台坏了时模块结论不可信 → 无法判断', () => {
    expect(marketStatus(facts({ workbench: { broken: true } }))).toMatchObject({
      level: 'unknown',
      status: 'cannot-tell',
    });
  });

  it('工作台自身坏了 → 无法启动，交给 agent', () => {
    const decision = marketStatus(facts({ isWorkbench: true, workbench: { broken: true } }));
    expect(decision).toMatchObject({ level: 'unusable', status: 'mount-failed' });
    expect(decision.fix.action).toBe('ask-agent');
  });

  it('每行最多给一条副注', () => {
    const cases = [
      facts({ latest: '0.2.0' }),
      facts({ capability: capability({ status: 'failed' }), pkg: '@x/d', latest: '0.2.0' }),
      facts({ workbench: { diskOlder: true, latest: '2.0.0' }, latest: '0.2.0' }),
      facts({ capability: capability({ status: 'outdated', needs: [need({ status: 'outdated', missing: ['run'] })] }) }),
    ];
    for (const item of cases) expect(marketStatus(item).notices.length).toBeLessThanOrEqual(1);
  });
});

describe('侧栏徽标：红色优先，黄色取一条', () => {
  it('有不可用模块 → 模块异常，多个时带数量', () => {
    const one = marketStatus(facts({ capability: capability({ status: 'missing' }) }));
    expect(marketBadge([one])).toEqual({ tone: 'danger', badge: 'modules-problem' });
    const two = marketBadge([one, one]);
    expect(two).toMatchObject({ tone: 'danger', badge: 'modules-problem', count: 2 });
  });

  it('没有不可用模块时按黄色顺序取一条', () => {
    const restart = marketStatus(facts({ workbench: { pendingRestart: true } }));
    const update = marketStatus(facts({ latest: '0.2.0' }));
    expect(marketBadge([update, restart])).toMatchObject({ tone: 'warning', badge: 'restart' });
    expect(marketBadge([update])).toMatchObject({ tone: 'warning', badge: 'updates' });
    expect(marketBadge([marketStatus(facts())])).toBeNull();
  });

  it('工作台坏了也算红色', () => {
    expect(marketBadge([], { workbenchBroken: true })).toEqual({
      tone: 'danger',
      badge: 'workbench-problem',
    });
  });
});

describe('交叉：两个条件同时成立时谁赢', () => {
  const cases: readonly {
    readonly name: string;
    readonly facts: MarketFacts;
    readonly level: string;
    readonly status: string;
    readonly notices: readonly string[];
    readonly fix: string;
    readonly manual?: boolean;
  }[] = [
    {
      name: '缺命令 + 依赖有新版本',
      facts: facts({
        capability: capability({
          status: 'outdated',
          needs: [need({ status: 'outdated', missing: ['run'], command: 'c', installed: '1', latest: '2' })],
        }),
      }),
      level: 'unusable',
      status: 'unavailable',
      notices: ['missing-command'],
      fix: 'update-dep',
    },
    {
      name: '缺命令 + 没有可执行命令',
      facts: facts({
        capability: capability({ status: 'outdated', needs: [need({ status: 'outdated', missing: ['run'] })] }),
      }),
      level: 'unusable',
      status: 'unavailable',
      notices: ['missing-command'],
      fix: 'ask-agent',
      manual: true,
    },
    {
      name: '依赖没装 + 有新版',
      facts: facts({
        capability: capability({ status: 'missing', needs: [need({ status: 'missing' })] }),
        latest: '0.2.0',
      }),
      level: 'unusable',
      status: 'unavailable',
      notices: ['missing-dep'],
      fix: 'install-dep',
    },
    {
      name: '无法启动 + 有新版',
      facts: facts({ capability: capability({ status: 'failed' }), latest: '0.2.0', pkg: '@p/demo' }),
      level: 'unusable',
      status: 'mount-failed',
      notices: ['reinstallable'],
      fix: 'reinstall',
    },
    {
      name: '已卸载 + 有新版',
      facts: facts({ released: true, latest: '0.2.0', pkg: '@p/demo' }),
      level: 'absent',
      status: 'removed',
      notices: [],
      fix: 'reinstall',
    },
    {
      name: '有新版 + 待重启',
      facts: facts({ latest: '0.2.0', workbench: { pendingRestart: true } }),
      level: 'attention',
      status: 'restart-pending',
      notices: [],
      fix: 'none',
    },
    {
      name: '有新版 + 待迁移',
      facts: facts({ latest: '0.2.0', followUp: true }),
      level: 'attention',
      status: 'migration-pending',
      notices: [],
      fix: 'migrate',
    },
    {
      name: '有新版 + 新版被挡',
      facts: facts({ latest: '0.2.0', blocked: { kind: 'needs-workbench' } }),
      level: 'usable',
      status: 'installed',
      notices: ['new-version-blocked'],
      fix: 'none',
    },
    {
      name: '可用 + 工作台重启会回退',
      facts: facts({ workbench: { diskOlder: true, latest: '9.9.9', pkg: '@w/core' } }),
      level: 'attention',
      status: 'cannot-tell',
      notices: ['restart-rollback'],
      fix: 'update-workbench',
    },
    {
      name: '可用 + 工作台坏了',
      facts: facts({ workbench: { broken: true } }),
      level: 'unknown',
      status: 'cannot-tell',
      notices: [],
      fix: 'none',
    },
    {
      name: '运行时对不上 + 有新版',
      facts: facts({ capability: capability({ status: 'unsupported' }), latest: '0.2.0' }),
      level: 'unusable',
      status: 'unavailable',
      notices: [],
      fix: 'update-workbench',
    },
    {
      name: '未加载 + 有新版',
      facts: facts({ refused: true, latest: '0.2.0', pkg: '@p/demo' }),
      level: 'unusable',
      status: 'not-loaded',
      notices: [],
      fix: 'reinstall',
    },
  ];

  for (const item of cases) {
    it(item.name, () => {
      const decision = marketStatus(item.facts);
      expect(decision.level).toBe(item.level);
      expect(decision.status).toBe(item.status);
      expect(decision.notices).toEqual(item.notices);
      expect(decision.fix.action).toBe(item.fix);
      expect(decision.manual === true).toBe(item.manual === true);
    });
  }

  it('徽标：两处异常带数量，异常压过有新版本，待迁移压过有新版本', () => {
    const broken = (unit: string): ReturnType<typeof marketStatus> =>
      marketStatus({ unit, capability: capability({ unit, status: 'failed' }), pkg: `@p/${unit}` });
    const update = marketStatus(facts({ unit: 'b', latest: '0.2.0' }));
    const migrate = marketStatus(facts({ unit: 'c', latest: '0.2.0', followUp: true }));

    expect(marketBadge([broken('a'), broken('b')])).toMatchObject({ badge: 'modules-problem', count: 2 });
    expect(marketBadge([broken('a'), update])).toMatchObject({ badge: 'modules-problem' });
    expect(marketBadge([broken('a'), update]).count).toBeUndefined();
    expect(marketBadge([migrate, update])).toMatchObject({ badge: 'migration' });
    expect(marketBadge([broken('a')], { workbenchBroken: true })).toMatchObject({ badge: 'modules-problem' });
  });
});

describe('词表：每个键在两种语言里都有', () => {
  it('状态 / 副注 / 按钮 / 徽标的文案键都齐', () => {
    const keys = [
      ...Object.values(MARKET_STATUS_KEY),
      ...Object.values(MARKET_NOTICE_KEY),
      MARKET_MANUAL_KEY,
      ...Object.values(MARKET_FIX_KEY).filter((key) => key !== ''),
      ...Object.values(MARKET_BADGE_KEY),
    ];
    for (const dictionary of Object.values(dictionaries)) {
      const present = new Set(Object.keys(dictionary));
      for (const key of keys) expect(present.has(key)).toBe(true);
    }
  });
});
