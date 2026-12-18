import { depOnlyOutdated, type UnitCapability } from '../contract/unit/unit-capability.js';
import { requirementVersionText } from './bundle-requirements.js';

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
  'update-available',
  'deps-newer',
  'deps-mismatch',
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
 * 市场行的副注：只写“是什么”，版本号与命令进详情。键即取值，顺序即优先级。
 */
export const MARKET_NOTICE_KEY = {
  'restart-rollback': 'panels.market.notice.restartRollback',
  'version-needs-workbench': 'panels.market.notice.needsWorkbench',
  'version-needs-workbench-version': 'panels.market.notice.needsWorkbenchVersion',
  'version-needs-host': 'panels.market.needsHostVersion',
  'version-unverified': 'panels.market.notice.unverifiedVersion',
  'new-version': 'panels.market.moduleOutdated',
  'deps-newer': 'panels.market.depsHaveUpdate',
  'missing-command': 'panels.market.notice.missingCommand',
  'missing-dep': 'panels.market.notice.missingDep',
} as const;

/**
 * 市场行的副注。
 */
export type MarketNotice = keyof typeof MARKET_NOTICE_KEY;

/**
 * 副注的取值清单，顺序与判定一致。
 */
export const MARKET_NOTICES: readonly MarketNotice[] = Object.keys(MARKET_NOTICE_KEY) as readonly MarketNotice[];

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
  readonly noticeParams?: Readonly<Record<string, string>>;
}

/**
 * 模块更新被拦下来的原因。
 */
export interface MarketBlocked {
  readonly kind: 'needs-workbench' | 'incompatible' | 'unverified';
  readonly requirement?: string;
  readonly runtime?: string;
}

/**
 * 契约里的被挡形状；与 {@link MarketBlocked} 只差字段名，用 `never` 钉住两侧，
 * 免得把已经折过的结论再折一次。
 */
export interface MarketBlockedSource {
  readonly kind: MarketBlocked['kind'];
  readonly requirements?: Readonly<Record<string, string>> | undefined;
  readonly runtimeVersion?: string | undefined;
  readonly requirement?: never;
  readonly runtime?: never;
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
  readonly installedBlocked?: MarketBlocked;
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
  'update-available': 'panels.market.moduleOutdated',
  'deps-newer': 'panels.market.depsHaveUpdate',
  'deps-mismatch': 'panels.market.depsMismatch',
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
  noticeParams?: Readonly<Record<string, string>>,
): MarketDecision => ({ level, status, notices, fix, ...(noticeParams === undefined ? {} : { noticeParams }) });

/**
 * 把一单元的事实归到一个结论：同一份事实只算一次，六个显示面都从这里取。
 */
export function marketStatus(facts: MarketFacts): MarketDecision {
  const workbench = facts.workbench;
  const askAgent: MarketFix = { action: 'ask-agent', ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }) };
  const specFix = (action: MarketFixAction): MarketFix => ({
    action,
    ...(facts.spec === undefined ? {} : { spec: facts.spec }),
    ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }),
  });
  const install = specFix('install');
  const reinstall = specFix('reinstall');
  const updateWorkbench: MarketFix = {
    action: 'update-workbench',
    ...(workbench?.pkg === undefined ? {} : { target: workbench.pkg }),
  };
  const blocked = facts.blocked;

  if (facts.isWorkbench === true) {
    if (workbench?.broken === true) return of('unusable', 'mount-failed', askAgent);
    if (facts.followUp === true) return of('attention', 'migration-pending', { action: 'migrate' });
    if (workbench?.diskOlder === true) {
      return of('attention', 'restart-pending', workbench.latest === undefined ? NONE : updateWorkbench, [
        'restart-rollback',
      ], { version: facts.installed ?? '' });
    }
    if (workbench?.pendingRestart === true) return of('attention', 'restart-pending', NONE);
    if (facts.latest !== undefined && facts.latest !== facts.installed) {
      return blocked === undefined
        ? of('attention', 'update-available', NONE, ['new-version'])
        : blockedDecision(blocked, of('attention', 'update-available', NONE, ['new-version']));
    }
    return of('usable', 'installed', NONE);
  }

  if (facts.released === true) return of('absent', 'removed', install);

  if (facts.refused === true) return of('unusable', 'not-loaded', askAgent);

  if (facts.capability === null) return of('unknown', 'checking', NONE);

  const capability: UnitCapability =
    facts.capability ?? { unit: facts.unit, status: facts.installed === undefined ? 'unchecked' : 'ok', needs: [] };

  if (capability.status === 'unchecked') return of('unknown', 'checking', NONE);

  if (capability.status === 'failed') {
    return facts.pkg === undefined
      ? of('unusable', 'mount-failed', askAgent)
      : of('unusable', 'mount-failed', reinstall);
  }

  if (capability.status === 'unsupported') return of('unusable', 'unavailable', updateWorkbench);

  if (capability.status === 'missing') {
    if (facts.installed === undefined) {
      return of('absent', 'absent', {
        action: 'install',
        ...(facts.spec === undefined ? {} : { spec: facts.spec }),
        ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }),
      });
    }
    const mismatch = capability.needs.find((need) => need.status === 'unsatisfied' && need.kind === 'lib');
    if (mismatch !== undefined) {
      return of('unusable', 'deps-mismatch', {
        action: 'update-dep',
        ...(mismatch.command === undefined ? {} : { command: mismatch.command }),
      });
    }
    return of('unusable', 'unavailable', { action: 'install-dep', ...(facts.spec === undefined ? {} : { spec: facts.spec }) }, [
      'missing-dep',
    ]);
  }

  if (capability.status === 'outdated' && !depOnlyOutdated(capability)) {
    const command = capability.needs.find((need) => need.status === 'outdated')?.command;
    return of(
      'unusable',
      'unavailable',
      command === undefined ? askAgent : { action: 'update-dep', command },
      ['missing-command'],
    );
  }

  if (facts.latest !== undefined && facts.latest !== facts.installed) {
    if (blocked !== undefined) return blockedDecision(blocked, of('attention', 'update-available', NONE));
    return of('attention', 'update-available', { action: 'update' });
  }
  if (facts.installedBlocked !== undefined) {
    return blockedDecision(facts.installedBlocked, of('attention', 'installed', NONE));
  }
  if (capability.status === 'outdated') {
    return of('attention', 'deps-newer', depFixOf(capability));
  }
  return of('usable', 'installed', NONE);
}

function depFixOf(capability: UnitCapability): MarketFix {
  const command = capability.needs.find((need) => need.status === 'outdated')?.command;
  return { action: 'update-dep', ...(command === undefined ? {} : { command }) };
}

function blockedDecision(blocked: MarketBlocked, base: MarketDecision): MarketDecision {
  if (blocked.kind === 'needs-workbench') {
    if (blocked.requirement !== undefined && blocked.runtime !== undefined) {
      return {
        ...base,
        notices: ['version-needs-workbench-version'],
        noticeParams: { version: blocked.requirement, runtime: blocked.runtime },
      };
    }
    return {
      ...base,
      notices: ['version-needs-workbench'],
    };
  }
  if (blocked.kind === 'incompatible') {
    const params: Record<string, string> = {};
    if (blocked.requirement !== undefined) params.version = blocked.requirement;
    if (blocked.runtime !== undefined) params.runtime = blocked.runtime;
    return { ...base, notices: ['version-needs-host'], noticeParams: params };
  }
  return { ...base, notices: ['version-unverified'] };
}

export const MARKET_BADGE_KEY = {
  'modules-problem': 'panels.market.hasProblem',
  'workbench-problem': 'panels.market.workbenchProblem',
  migration: 'panels.market.pendingFollowUp',
  drift: 'panels.market.needsReinstall',
  restart: 'panels.market.pendingRestart',
  'workbench-update': 'panels.market.workbenchNeedsUpdate',
  'need-update': 'panels.market.needUpdate',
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
  'need-update',
  'updates',
  'unknown',
];

const UPDATE_FIXES: ReadonlySet<string> = new Set(['update', 'update-dep']);

/**
 * 把若干结论合成侧栏徽标：红色优先，黄色按固定顺序取第一条。
 */
export function marketBadge(
  decisions: readonly MarketDecision[],
  extra: { readonly workbenchBroken?: boolean; readonly workbenchDiskOlder?: boolean } = {},
): MarketBadgeState | null {
  const unusable = decisions.filter((item) => item.level === 'unusable');
  const broken = unusable.filter((item) => !UPDATE_FIXES.has(item.fix.action)).length;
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
      case 'need-update':
        return unusable.some((item) => UPDATE_FIXES.has(item.fix.action));
      case 'drift':
        return false;
      case 'workbench-update':
        return (
          extra.workbenchDiskOlder === true ||
          decisions.some(
            (item) => item.status === 'installed' && item.notices.includes('version-needs-workbench-version'),
          )
        );
      case 'updates':
        return decisions.some(
          (item) =>
            item.status === 'update-available' ||
            item.status === 'deps-newer' ||
            item.notices.includes('version-needs-workbench') ||
            item.notices.includes('version-needs-workbench-version') ||
            item.notices.includes('version-needs-host') ||
            item.notices.includes('version-unverified'),
        );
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

/**
 * 把契约里的更新阻断（带 requirements / runtimeVersion）折成判定用的阻断。
 * @param block 契约里的阻断，可能只有 requirements。
 * @returns 判定用的阻断；没有就返回 undefined。
 */
export function marketBlockedOf(
  block: MarketBlockedSource | undefined,
): MarketBlocked | undefined {
  if (block === undefined) return undefined;
  const requirement = requirementVersionText(block.requirements);
  const runtime = block.runtimeVersion;
  return {
    kind: block.kind,
    ...(requirement === undefined ? {} : { requirement }),
    ...(runtime === undefined ? {} : { runtime }),
  };
}

/**
 * 一条能力结论能不能让选择面与配置行算「能用」。
 * @param capability 能力结论；没有读数时按能用处理。
 */
export function marketCapabilityUsable(capability: UnitCapability | undefined): boolean {
  if (capability === undefined) return true;
  if (capability.released === true) return false;
  if (capability.status === 'outdated') return depOnlyOutdated(capability);
  return capability.status === 'ok' || capability.status === 'degraded' || capability.status === 'unchecked';
}
