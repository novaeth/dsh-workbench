import { depOnlyOutdated, type UnitCapability } from '../contract/unit-capability.js';

/**
 * 一个单元在市场里的四档颜色含义：能用、能用但有事要处理、不能用、没有或不知道。
 */
export const MARKET_LEVELS = ['usable', 'attention', 'unusable', 'unknown', 'absent'] as const;

/**
 * 市场颜色的档位。
 */
export type MarketLevel = (typeof MARKET_LEVELS)[number];

/**
 * 市场行第一段的状态词。
 */
export const MARKET_STATUSES = [
  'installed',
  'unavailable',
  'mount-failed',
  'not-loaded',
  'removed',
  'absent',
  'checking',
  'cannot-tell',
  'restart-pending',
  'migration-pending',
] as const;

/**
 * 市场行第一段的状态。
 */
export type MarketStatus = (typeof MARKET_STATUSES)[number];

/**
 * 市场行的副注：只写“是什么”，版本号与命令进详情。
 */
export const MARKET_NOTICES = [
  'restart-rollback',
  'new-version-blocked',
  'new-version',
  'deps-newer',
  'missing-command',
  'missing-dep',
  'reinstallable',
] as const;

/**
 * 市场行的副注。
 */
export type MarketNotice = (typeof MARKET_NOTICES)[number];

/**
 * 主按钮的动作；一行只有一颗，其余收进详情。
 */
export const MARKET_FIX_ACTIONS = [
  'update',
  'update-dep',
  'install-dep',
  'install',
  'reinstall',
  'update-workbench',
  'migrate',
  'ask-agent',
  'none',
] as const;

/**
 * 主按钮的动作。
 */
export type MarketFixAction = (typeof MARKET_FIX_ACTIONS)[number];

/**
 * 主按钮派生出来的动作与它需要的目标。
 */
export interface MarketFix {
  readonly action: MarketFixAction;
  readonly target?: string;
  readonly spec?: string;
  readonly command?: string;
  readonly pkg?: string;
}

/**
 * 一个单元在市场里的结论：颜色、状态词、副注、主按钮。
 */
export interface MarketDecision {
  readonly level: MarketLevel;
  readonly status: MarketStatus;
  readonly notices: readonly MarketNotice[];
  readonly fix: MarketFix;
  readonly manual?: boolean;
}

/**
 * 模块更新被拦下来的原因。
 */
export interface MarketBlocked {
  readonly kind: 'needs-workbench' | 'incompatible' | 'unverified';
}

/**
 * 工作台自身的版本状态；模块的结论在它不稳时不可信。
 */
export interface MarketWorkbenchFacts {
  readonly pkg?: string;
  readonly installed?: string;
  readonly latest?: string;
  readonly running?: string;
  readonly diskOlder?: boolean;
  readonly pendingRestart?: boolean;
  readonly broken?: boolean;
}

/**
 * 判定一份模块状态所需的全部事实；缺的字段按“不知道”处理。
 */
export interface MarketFacts {
  readonly unit: string;
  readonly capability?: UnitCapability | null;
  readonly released?: boolean;
  readonly refused?: boolean;
  readonly installed?: string;
  readonly latest?: string;
  readonly blocked?: MarketBlocked;
  readonly spec?: string;
  readonly pkg?: string;
  readonly workbench?: MarketWorkbenchFacts;
  readonly followUp?: boolean;
  readonly isWorkbench?: boolean;
}

/**
 * 状态词对应的文案键。
 */
export const MARKET_STATUS_KEY: Readonly<Record<MarketStatus, string>> = {
  installed: 'panels.market.installed',
  unavailable: 'panels.market.notUsable',
  'mount-failed': 'panels.market.mountFailed',
  'not-loaded': 'panels.market.notLoaded',
  removed: 'panels.market.removed',
  absent: 'panels.market.notInstalled',
  checking: 'panels.market.checking',
  'cannot-tell': 'panels.market.cannotTell',
  'restart-pending': 'panels.market.pendingRestartState',
  'migration-pending': 'panels.market.migrationPending',
};

/**
 * 副注对应的文案键。
 */
export const MARKET_NOTICE_KEY: Readonly<Record<MarketNotice, string>> = {
  'restart-rollback': 'panels.market.notice.restartRollback',
  'new-version-blocked': 'panels.market.notice.newVersionBlocked',
  'new-version': 'panels.market.moduleOutdated',
  'deps-newer': 'panels.market.depsHaveUpdate',
  'missing-command': 'panels.market.notice.missingCommand',
  'missing-dep': 'panels.market.notice.missingDep',
  reinstallable: 'panels.market.notice.reinstallable',
};

/**
 * 「需要人动手」这条副注的文案键；它是一条限定语，不占副注位。
 */
export const MARKET_MANUAL_KEY = 'panels.market.notice.manual';

/**
 * 主按钮对应的文案键。
 */
export const MARKET_FIX_KEY: Readonly<Record<MarketFixAction, string>> = {
  update: 'panels.market.update',
  'update-dep': 'panels.market.updateDeps',
  'install-dep': 'panels.market.installDeps',
  install: 'panels.market.install',
  reinstall: 'panels.market.reinstall',
  'update-workbench': 'panels.market.updateWorkbench',
  migrate: 'panels.market.migrateAction',
  'ask-agent': 'panels.market.askAgent',
  none: '',
};

const NONE: MarketFix = { action: 'none' };

const of = (
  level: MarketLevel,
  status: MarketStatus,
  fix: MarketFix,
  notices: readonly MarketNotice[] = [],
  manual = false,
): MarketDecision => ({ level, status, notices, fix, ...(manual ? { manual: true } : {}) });

/**
 * 把一单元的事实归到一个结论：同一份事实只算一次，六个显示面都从这里取。
 */
export function marketStatus(facts: MarketFacts): MarketDecision {
  const workbench = facts.workbench;
  const askAgent: MarketFix = { action: 'ask-agent', ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }) };
  const reinstall: MarketFix = {
    action: 'reinstall',
    ...(facts.spec === undefined ? {} : { spec: facts.spec }),
    ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }),
  };
  const updateWorkbench: MarketFix = {
    action: 'update-workbench',
    ...(workbench?.pkg === undefined ? {} : { target: workbench.pkg }),
  };

  if (facts.isWorkbench === true) {
    if (workbench?.broken === true) return of('unusable', 'mount-failed', askAgent);
    if (workbench?.diskOlder === true) {
      return {
        ...of('attention', 'restart-pending', workbench.latest === undefined ? NONE : updateWorkbench, [
          'restart-rollback',
        ]),
      };
    }
    if (workbench?.pendingRestart === true) return of('attention', 'restart-pending', NONE);
    if (facts.latest !== undefined && facts.latest !== facts.installed) {
      return of('usable', 'installed', { action: 'update' }, ['new-version']);
    }
    return of('usable', 'installed', NONE);
  }

  if (facts.released === true) return of('absent', 'removed', reinstall);

  if (facts.refused === true) {
    return facts.pkg === undefined
      ? of('unusable', 'not-loaded', askAgent, [], true)
      : of('unusable', 'not-loaded', reinstall);
  }

  if (workbench?.broken === true) return of('unknown', 'cannot-tell', NONE);
  if (workbench?.diskOlder === true) {
    return of('attention', 'cannot-tell', workbench.latest === undefined ? NONE : updateWorkbench, [
      'restart-rollback',
    ]);
  }

  if (facts.capability === null) return of('unknown', 'checking', NONE);

  const capability: UnitCapability =
    facts.capability ?? { unit: facts.unit, status: facts.installed === undefined ? 'unchecked' : 'ok', needs: [] };

  if (capability.status === 'unchecked') return of('unknown', 'checking', NONE);

  if (capability.status === 'failed') {
    return facts.pkg === undefined
      ? of('unusable', 'mount-failed', askAgent, [], true)
      : of('unusable', 'mount-failed', reinstall, ['reinstallable']);
  }

  if (capability.status === 'unsupported') return of('unusable', 'unavailable', updateWorkbench);

  if (capability.status === 'missing') {
    return of('unusable', 'unavailable', { action: 'install-dep', ...(facts.spec === undefined ? {} : { spec: facts.spec }) }, [
      'missing-dep',
    ]);
  }

  if (capability.status === 'outdated' && !depOnlyOutdated(capability)) {
    const command = capability.needs.find((need) => need.status === 'outdated')?.command;
    if (command === undefined) return of('unusable', 'unavailable', askAgent, ['missing-command'], true);
    return of('unusable', 'unavailable', { action: 'update-dep', command }, ['missing-command']);
  }

  if (workbench?.pendingRestart === true) return of('attention', 'restart-pending', NONE);
  if (facts.followUp === true) {
    return of('attention', 'migration-pending', { action: 'migrate' });
  }

  if (facts.blocked?.kind === 'needs-workbench') {
    return of('usable', 'installed', workbench?.latest === undefined ? NONE : updateWorkbench, [
      'new-version-blocked',
    ]);
  }
  if (facts.blocked?.kind === 'incompatible') {
    return of('usable', 'installed', NONE, ['new-version-blocked']);
  }
  if (facts.latest !== undefined && facts.latest !== facts.installed) {
    return of('usable', 'installed', { action: 'update' }, ['new-version']);
  }
  if (capability.status === 'outdated') {
    const command = capability.needs.find((need) => need.status === 'outdated')?.command;
    return of('usable', 'installed', { action: 'update-dep', ...(command === undefined ? {} : { command }) }, [
      'deps-newer',
    ]);
  }
  return of('usable', 'installed', NONE);
}

/**
 * 侧栏徽标的文案键。
 */
export const MARKET_BADGE_KEY = {
  'modules-problem': 'panels.market.hasProblem',
  'workbench-problem': 'panels.market.workbenchProblem',
  migration: 'panels.market.pendingFollowUp',
  drift: 'panels.market.needsReinstall',
  restart: 'panels.market.pendingRestart',
  'workbench-update': 'panels.market.workbenchNeedsUpdate',
  updates: 'panels.market.hasNew',
  unknown: 'panels.market.unchecked',
} as const;

/**
 * 徽标的种类。
 */
export type MarketBadge = keyof typeof MARKET_BADGE_KEY;

/**
 * 徽标：一条颜色 + 文案键，可能带数量。
 */
export interface MarketBadgeState {
  readonly tone: 'danger' | 'warning';
  readonly badge: MarketBadge;
  readonly count?: number;
}

const BADGE_ORDER: readonly MarketBadge[] = [
  'modules-problem',
  'workbench-problem',
  'migration',
  'drift',
  'restart',
  'workbench-update',
  'updates',
  'unknown',
];

/**
 * 把若干结论合成侧栏徽标：红色优先，黄色按固定顺序取第一条。
 */
export function marketBadge(
  decisions: readonly MarketDecision[],
  extra: { readonly workbenchBroken?: boolean } = {},
): MarketBadgeState | null {
  const broken = decisions.filter((item) => item.level === 'unusable').length;
  if (broken > 0) {
    return { tone: 'danger', badge: 'modules-problem', ...(broken > 1 ? { count: broken } : {}) };
  }
  if (extra.workbenchBroken === true) return { tone: 'danger', badge: 'workbench-problem' };

  const present = (badge: MarketBadge): boolean => {
    switch (badge) {
      case 'migration':
        return decisions.some((item) => item.status === 'migration-pending');
      case 'restart':
        return decisions.some((item) => item.status === 'restart-pending');
      case 'drift':
        return decisions.some((item) => item.notices.includes('reinstallable'));
      case 'updates':
        return decisions.some((item) => item.notices.includes('new-version'));
      case 'unknown':
        return decisions.some((item) => item.status === 'cannot-tell' || item.status === 'checking');
      default:
        return false;
    }
  };

  for (const badge of BADGE_ORDER) {
    if (badge !== 'modules-problem' && badge !== 'workbench-problem' && present(badge)) {
      return { tone: 'warning', badge };
    }
  }
  return null;
}
