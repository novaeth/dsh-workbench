import { describe, expect, it } from 'vitest';
import type { ActivityKind } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow, MarketRowAction } from '../../market/market-rows/market-row-types';
import type { MarketActionTargetKind } from '../../market/market-state/market-action-spec';
import {
  MARKET_ACTION_SPECS,
  MARKET_PROGRESS_KEY,
  actionLabelKey,
  actionOfActivity,
  actionSpecOf,
  assumedAppliedOf,
  awaitsReadBackOf,
  depsOnlyInstall,
  isHighlightAction,
  progressKeyOf,
  steadyOf,
  toastKeyOf,
  updateVerdictApplies,
  verbOf,
  verbOfAction,
} from '../../market/market-state/market-action-spec';
import { actionToastOf } from '../../market/market-state/market-action-text';
import { rowOf as baseRowOf } from '../../market/__tests__/row-fixture';
import { updateVerdictOf } from '../../market/market-rows/market-update-verdict';

const ALL_ACTIONS: readonly MarketRowAction[] = [
  'install',
  'update',
  'update-bundle',
  'install-version',
  'uninstall',
  'remove-bundle',
  'update-dependency',
  'update-plugin',
  'uninstall-plugin',
  'update-workbench',
  'migrate-workbench',
  'dismiss-followup',
  'ask-agent',
];

const BASE: Readonly<
  Record<
    MarketRowAction,
    {
      readonly verb: string;
      readonly label: string;
      readonly progress: string;
      readonly toast: string | undefined;
      readonly confirmKind: 'none' | 'page' | 'risk';
      readonly control: 'button' | 'copy-agent';
      readonly danger: boolean;
      readonly removalPlaceholder: boolean;
      readonly assumedApplied: boolean;
      readonly steady: boolean;
      readonly swapUntil: boolean;
      readonly targetKind: MarketActionTargetKind;
      readonly updateVerdict: boolean;
      readonly highlight: boolean;
    }
  >
> = {
  install: {
    verb: 'install',
    label: 'panels.market.install',
    progress: 'panels.market.installing',
    toast: 'panels.market.toastInstalled',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    highlight: false,
  },
  update: {
    verb: 'update-deps',
    label: 'panels.market.updateDeps',
    progress: 'panels.market.updatingDeps',
    toast: 'panels.market.toastDepsUpdated',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: true,
    steady: true,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    highlight: true,
  },
  'update-bundle': {
    verb: 'update',
    label: 'panels.market.update',
    progress: 'panels.market.updating',
    toast: 'panels.market.toastUpdated',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: true,
    steady: true,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: true,
    highlight: true,
  },
  'install-version': {
    verb: 'update-version',
    label: 'panels.market.update',
    progress: 'panels.market.updating',
    toast: 'panels.market.toastUpdated',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: false,
    steady: true,
    swapUntil: false,
    targetKind: 'spec',
    updateVerdict: false,
    highlight: true,
  },
  uninstall: {
    verb: 'remove',
    label: 'panels.market.uninstall',
    progress: 'panels.market.uninstalling',
    toast: 'panels.market.toastUninstalled',
    confirmKind: 'page',
    control: 'button',
    danger: true,
    removalPlaceholder: true,
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    highlight: false,
  },
  'remove-bundle': {
    verb: 'remove',
    label: 'panels.market.uninstall',
    progress: 'panels.market.uninstalling',
    toast: 'panels.market.toastUninstalled',
    confirmKind: 'page',
    control: 'button',
    danger: true,
    removalPlaceholder: true,
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    highlight: false,
  },
  'update-dependency': {
    verb: 'update-deps',
    label: 'panels.market.updateDeps',
    progress: 'panels.market.updatingDeps',
    toast: 'panels.market.toastDepsUpdated',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'dependency',
    updateVerdict: false,
    highlight: true,
  },
  'update-plugin': {
    verb: 'update',
    label: 'panels.market.update',
    progress: 'panels.market.updating',
    toast: 'panels.market.toastUpdated',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    highlight: true,
  },
  'uninstall-plugin': {
    verb: 'remove',
    label: 'panels.market.uninstall',
    progress: 'panels.market.uninstalling',
    toast: 'panels.market.toastUninstalled',
    confirmKind: 'page',
    control: 'button',
    danger: true,
    removalPlaceholder: false,
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    highlight: false,
  },
  'update-workbench': {
    verb: 'update-workbench',
    label: 'panels.market.update',
    progress: 'panels.market.updating',
    toast: 'panels.market.toastWorkbenchUpdated',
    confirmKind: 'none',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: false,
    steady: false,
    swapUntil: true,
    targetKind: 'name',
    updateVerdict: false,
    highlight: true,
  },
  'migrate-workbench': {
    verb: 'migrate-workbench',
    label: 'panels.market.migrateAction',
    progress: 'panels.market.migrating',
    toast: undefined,
    confirmKind: 'risk',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    highlight: false,
  },
  'dismiss-followup': {
    verb: 'dismiss-followup',
    label: 'panels.market.dismissFollowUp',
    progress: 'panels.market.dismissing',
    toast: undefined,
    confirmKind: 'risk',
    control: 'button',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'followup',
    updateVerdict: false,
    highlight: false,
  },
  'ask-agent': {
    verb: 'update-deps',
    label: 'askAgent.copy',
    progress: 'panels.market.working',
    toast: undefined,
    confirmKind: 'none',
    control: 'copy-agent',
    danger: false,
    removalPlaceholder: false,
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    highlight: false,
  },
};

function rowOf(overrides: Partial<Parameters<typeof baseRowOf>[0]> = {}): MarketRow {
  return baseRowOf({
    id: 'argocd',
    titleKey: 'argocd.title',
    state: 'outdated',
    canInstall: true,
    canUpdate: true,
    canUninstall: true,
    pkg: '@p/argocd',
    version: { installed: '1.0.0', latest: '1.1.0' },
    ...overrides,
  });
}

describe('市场行动语义表', () => {
  it('★ 每个动作都有描述，键与动作全集一致', () => {
    expect(Object.keys(MARKET_ACTION_SPECS).sort()).toEqual([...ALL_ACTIONS].sort());
    for (const action of ALL_ACTIONS) {
      expect(actionSpecOf(action)).toBe(MARKET_ACTION_SPECS[action]);
    }
  });

  it('★ 遍历所有动作：verb、标签、进度、toast、目标种类与标记都从表来', () => {
    for (const action of ALL_ACTIONS) {
      const expected = BASE[action];
      expect(verbOf(action), action).toBe(expected.verb);
      expect(actionLabelKey(undefined, action), action).toBe(expected.label);
      expect(progressKeyOf(undefined, action), action).toBe(expected.progress);
      expect(toastKeyOf(undefined, action), action).toBe(expected.toast);
      expect(assumedAppliedOf(action), action).toBe(expected.assumedApplied);
      expect(steadyOf(action), action).toBe(expected.steady);
      expect(updateVerdictApplies(action), action).toBe(expected.updateVerdict);
      expect(actionSpecOf(action).confirm.kind, action).toBe(expected.confirmKind);
      expect(actionSpecOf(action).shape.control, action).toBe(expected.control);
      expect(actionSpecOf(action).shape.danger, action).toBe(expected.danger);
      expect(actionSpecOf(action).removalPlaceholder, action).toBe(expected.removalPlaceholder);
      expect(actionSpecOf(action).swapUntil, action).toBe(expected.swapUntil);
      expect(actionSpecOf(action).targetKind, action).toBe(expected.targetKind);
      expect(isHighlightAction(action), action).toBe(expected.highlight);
    }
  });

  it('★ 形态矩阵：确认方式、按钮形态与高危 / 高亮标记都从表来', () => {
    expect(ALL_ACTIONS.filter((action) => actionSpecOf(action).confirm.kind === 'page')).toEqual([
      'uninstall',
      'remove-bundle',
      'uninstall-plugin',
    ]);
    expect(ALL_ACTIONS.filter((action) => actionSpecOf(action).confirm.kind === 'risk')).toEqual([
      'migrate-workbench',
      'dismiss-followup',
    ]);
    expect(ALL_ACTIONS.filter((action) => actionSpecOf(action).shape.danger)).toEqual([
      'uninstall',
      'remove-bundle',
      'uninstall-plugin',
    ]);
    expect(ALL_ACTIONS.filter((action) => actionSpecOf(action).shape.control === 'copy-agent')).toEqual([
      'ask-agent',
    ]);
    expect(actionSpecOf('migrate-workbench').confirm).toEqual({
      kind: 'risk',
      titleKey: 'panels.market.migrateConfirmTitle',
      detailKey: 'panels.market.migrateConfirmDetail',
      acknowledgeKey: 'panels.market.migrateConfirmAck',
      yesKey: 'panels.market.migrateConfirmYes',
    });
    expect(actionSpecOf('dismiss-followup').confirm).toEqual({
      kind: 'risk',
      titleKey: 'panels.market.dismissFollowUpTitle',
      detailKey: 'panels.market.dismissFollowUpDetail',
      acknowledgeKey: 'panels.market.dismissFollowUpAck',
      yesKey: 'panels.market.dismissFollowUpYes',
    });
    expect(ALL_ACTIONS.filter((action) => actionSpecOf(action).removalPlaceholder)).toEqual([
      'uninstall',
      'remove-bundle',
    ]);
  });
});

describe('活动 → toast 键', () => {
  it('★ 活动先解析成动作，toast 键只读动作 spec 的 copy（installing-deps 走 depsInstall）', () => {
    const t = ((key: string) => key) as never;
    const toastOf = (kind: ActivityKind, target: string): string | undefined => {
      const action = actionOfActivity(kind, target);
      return action === undefined ? undefined : actionToastOf({ requestId: 'r1', target, action, kind, since: 0 }, t);
    };
    expect(toastOf('installing', 'unit:argocd')).toBe('panels.market.toastInstalled');
    expect(toastOf('installing-deps', 'unit:argocd')).toBe('panels.market.toastDepsInstalled');
    expect(toastOf('updating', 'unit:argocd')).toBe('panels.market.toastDepsUpdated');
    expect(toastOf('updating', 'plugin:@p/x')).toBe('panels.market.toastUpdated');
    expect(toastOf('updating', 'workbench:self')).toBe('panels.market.toastWorkbenchUpdated');
    expect(toastOf('updating-deps', 'shared:lib:foo')).toBe('panels.market.toastDepsUpdated');
    expect(toastOf('removing', 'unit:argocd')).toBe('panels.market.toastUninstalled');
    expect(toastOf('removing', 'plugin:@p/x')).toBe('panels.market.toastUninstalled');
    expect(toastOf('migrating', 'workbench:self')).toBeUndefined();
    expect(toastOf('dismissing', 'followup:f1')).toBeUndefined();
  });
});

describe('标签、进度与 toast 特例', () => {
  it('★ update-workbench 用通用的「更新」标签，但 toast 专用', () => {
    expect(actionLabelKey(undefined, 'update-workbench')).toBe('panels.market.update');
    expect(toastKeyOf(undefined, 'update-workbench')).toBe('panels.market.toastWorkbenchUpdated');
  });

  it('★ install-version 在漂移 / 坏 / 不可用时说「重新安装」，verb 仍是 update-version', () => {
    const drift = rowOf({ problem: { kind: 'drift', declared: '2.0.0', installed: '1.0.0' } });
    const mismatch = rowOf({ stateToken: 'pluginVersionMismatch' });
    const broken = rowOf({ state: 'broken' });
    const unusable = rowOf({ state: 'unusable' });
    for (const row of [drift, mismatch, broken, unusable]) {
      expect(actionLabelKey(row, 'install-version')).toBe('panels.market.reinstall');
      expect(toastKeyOf(row, 'install-version')).toBe('panels.market.toastReinstalled');
      expect(progressKeyOf(row, 'install-version')).toBe('panels.market.updating');
      expect(verbOfAction(row, 'install-version')).toBe('update-version');
    }
  });

  it('★ 本地/已装的 install 说「安装依赖」，verb 是 install-deps；普通安装不变', () => {
    const local = rowOf({ local: true });
    const installed = rowOf({ local: false });
    const fresh = rowOf({ version: undefined, canInstall: true, state: 'missing' });
    for (const row of [local, installed]) {
      expect(depsOnlyInstall(row, 'install')).toBe(true);
      expect(actionLabelKey(row, 'install')).toBe('panels.market.installDeps');
      expect(progressKeyOf(row, 'install')).toBe('panels.market.installingDeps');
      expect(toastKeyOf(row, 'install')).toBe('panels.market.toastDepsInstalled');
      expect(verbOfAction(row, 'install')).toBe('install-deps');
    }
    expect(depsOnlyInstall(fresh, 'install')).toBe(false);
    expect(depsOnlyInstall(installed, 'update')).toBe(false);
    expect(actionLabelKey(fresh, 'install')).toBe('panels.market.install');
    expect(progressKeyOf(fresh, 'install')).toBe('panels.market.installing');
    expect(toastKeyOf(fresh, 'install')).toBe('panels.market.toastInstalled');
    expect(verbOfAction(fresh, 'install')).toBe('install');
  });

  it('★ dismiss-followup 的进度统一为「正在取消提醒…」，不再用进行中', () => {
    expect(progressKeyOf(undefined, 'dismiss-followup')).toBe('panels.market.dismissing');
    expect(progressKeyOf(rowOf({ followUp: { id: 'f1', kind: 'data-migration', hard: false } }), 'dismiss-followup')).toBe(
      'panels.market.dismissing',
    );
    expect(MARKET_PROGRESS_KEY.dismissing).toBe('panels.market.dismissing');
    expect(MARKET_PROGRESS_KEY.dismissing).not.toBe('panels.market.inProgress');
  });
});

describe('读回、假定生效与结果判定', () => {
  it('★ 读回只在 applied 时生效，并按动作区分随时、看版本、不读回', () => {
    expect(awaitsReadBackOf('update', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('update-dependency', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('update-plugin', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('uninstall', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('remove-bundle', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('uninstall-plugin', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('update-bundle', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('update-bundle', 'applied', '1.1.0')).toBe(true);
    expect(awaitsReadBackOf('install-version', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('install-version', 'applied', '1.1.0')).toBe(true);
    expect(awaitsReadBackOf('install', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('update-workbench', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('migrate-workbench', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('dismiss-followup', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('ask-agent', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('update', 'restart-required', undefined)).toBe(false);
    expect(awaitsReadBackOf('uninstall', 'failed', undefined)).toBe(false);
  });

  it('★ 更新回执判定只对 update-bundle 生效', () => {
    const change = { application: 'applied', stage: 'install', changed: true, target: 'x' } as never;
    expect(updateVerdictOf({ action: 'update', change, module: { kind: 'not-module' } })).toEqual({ kind: 'ok' });
    expect(updateVerdictOf({ action: 'update-bundle', change, module: { kind: 'not-module' } })).toEqual({
      kind: 'gone',
    });
  });
});

describe('journal kind/target 到动作的折叠', () => {
  it('★ 安装与更新按目标折叠出动作', () => {
    expect(actionOfActivity('installing', 'unit:argocd')).toBe('install');
    expect(actionOfActivity('installing-deps', 'unit:argocd')).toBe('install');
    expect(actionOfActivity('installing', 'spec:@p/widgets')).toBe('install');
    expect(actionOfActivity('updating', 'unit:argocd')).toBe('update');
    expect(actionOfActivity('updating', 'spec:@p/widgets')).toBe('update');
    expect(actionOfActivity('updating', 'plugin:@p/x')).toBe('update-plugin');
    expect(actionOfActivity('updating', 'workbench:self')).toBe('update-workbench');
    expect(actionOfActivity('updating-deps', 'unit:argocd')).toBe('update');
    expect(actionOfActivity('updating-deps', 'shared:lib:foo')).toBe('update-dependency');
  });

  it('★ 卸载、迁移与取消提醒按 kind/target 折叠；动作身份不修正', () => {
    expect(actionOfActivity('removing', 'unit:argocd')).toBe('uninstall');
    expect(actionOfActivity('removing', 'plugin:@p/x')).toBe('uninstall-plugin');
    expect(actionOfActivity('migrating', 'workbench:self')).toBe('migrate-workbench');
    expect(actionOfActivity('dismissing', 'followup:f1')).toBe('dismiss-followup');
    expect(actionOfActivity('updating', 'unit:argocd')).not.toBe('update-bundle');
    expect(actionOfActivity('removing', 'unit:argocd')).not.toBe('remove-bundle');
    expect(actionOfActivity('updating', 'spec:@p/widgets')).not.toBe('install-version');
  });
});
