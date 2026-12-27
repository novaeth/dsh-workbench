import type { ActivityKind, MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow, MarketRowAction } from '../market-rows/market-row-types';

export type MarketActionTargetKind = 'unit' | 'name' | 'spec' | 'dependency' | 'followup';

export type MarketActionReadBack = 'none' | 'always' | 'versioned';

export interface MarketActionActivityRule {
  readonly kind: ActivityKind;
  readonly target?: (target: string) => boolean;
}

export interface MarketActionCopy {
  readonly verb: MarketActionVerb;
  readonly labelKey: string;
  readonly progressKey: string;
  readonly toastKey?: string;
}

export interface MarketActionSpec {
  readonly confirm: boolean;
  readonly removalPlaceholder: boolean;
  readonly readBack: MarketActionReadBack;
  readonly assumedApplied: boolean;
  readonly steady: boolean;
  readonly swapUntil: boolean;
  readonly targetKind: MarketActionTargetKind;
  readonly updateVerdict: boolean;
  readonly copy: MarketActionCopy;
  readonly depsInstall?: MarketActionCopy;
  readonly reinstall?: MarketActionCopy;
  readonly activity: readonly MarketActionActivityRule[];
}

const pluginTarget = (target: string): boolean => target.startsWith('plugin:');
const notPluginTarget = (target: string): boolean => !target.startsWith('plugin:');
const sharedTarget = (target: string): boolean => target.startsWith('shared:');
const notSharedTarget = (target: string): boolean => !target.startsWith('shared:');
const workbenchTarget = (target: string): boolean => target === 'workbench:self';
const otherUpdatingTarget = (target: string): boolean => target !== 'workbench:self' && !pluginTarget(target);

export const MARKET_ACTION_SPECS: Readonly<Record<MarketRowAction, MarketActionSpec>> = {
  install: {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'none',
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    copy: {
      verb: 'install',
      labelKey: 'panels.market.install',
      progressKey: 'panels.market.installing',
      toastKey: 'panels.market.toastInstalled',
    },
    depsInstall: {
      verb: 'install-deps',
      labelKey: 'panels.market.installDeps',
      progressKey: 'panels.market.installingDeps',
      toastKey: 'panels.market.toastDepsInstalled',
    },
    activity: [{ kind: 'installing' }, { kind: 'installing-deps' }],
  },
  update: {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'always',
    assumedApplied: true,
    steady: true,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    copy: {
      verb: 'update-deps',
      labelKey: 'panels.market.updateDeps',
      progressKey: 'panels.market.updatingDeps',
      toastKey: 'panels.market.toastDepsUpdated',
    },
    activity: [
      { kind: 'updating', target: otherUpdatingTarget },
      { kind: 'updating-deps', target: notSharedTarget },
    ],
  },
  'update-bundle': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'versioned',
    assumedApplied: true,
    steady: true,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: true,
    copy: {
      verb: 'update',
      labelKey: 'panels.market.update',
      progressKey: 'panels.market.updating',
      toastKey: 'panels.market.toastUpdated',
    },
    activity: [],
  },
  'install-version': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'versioned',
    assumedApplied: false,
    steady: true,
    swapUntil: false,
    targetKind: 'spec',
    updateVerdict: false,
    copy: {
      verb: 'update-version',
      labelKey: 'panels.market.update',
      progressKey: 'panels.market.updating',
      toastKey: 'panels.market.toastUpdated',
    },
    reinstall: {
      verb: 'update-version',
      labelKey: 'panels.market.reinstall',
      progressKey: 'panels.market.updating',
      toastKey: 'panels.market.toastReinstalled',
    },
    activity: [],
  },
  uninstall: {
    confirm: true,
    removalPlaceholder: true,
    readBack: 'always',
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    copy: {
      verb: 'remove',
      labelKey: 'panels.market.uninstall',
      progressKey: 'panels.market.uninstalling',
      toastKey: 'panels.market.toastUninstalled',
    },
    activity: [{ kind: 'removing', target: notPluginTarget }],
  },
  'remove-bundle': {
    confirm: true,
    removalPlaceholder: true,
    readBack: 'always',
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    copy: {
      verb: 'remove',
      labelKey: 'panels.market.uninstall',
      progressKey: 'panels.market.uninstalling',
      toastKey: 'panels.market.toastUninstalled',
    },
    activity: [],
  },
  'update-dependency': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'always',
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'dependency',
    updateVerdict: false,
    copy: {
      verb: 'update-deps',
      labelKey: 'panels.market.updateDeps',
      progressKey: 'panels.market.updatingDeps',
      toastKey: 'panels.market.toastDepsUpdated',
    },
    activity: [{ kind: 'updating-deps', target: sharedTarget }],
  },
  'update-plugin': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'always',
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    copy: {
      verb: 'update',
      labelKey: 'panels.market.update',
      progressKey: 'panels.market.updating',
      toastKey: 'panels.market.toastUpdated',
    },
    activity: [{ kind: 'updating', target: pluginTarget }],
  },
  'uninstall-plugin': {
    confirm: true,
    removalPlaceholder: false,
    readBack: 'always',
    assumedApplied: true,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    copy: {
      verb: 'remove',
      labelKey: 'panels.market.uninstall',
      progressKey: 'panels.market.uninstalling',
      toastKey: 'panels.market.toastUninstalled',
    },
    activity: [{ kind: 'removing', target: pluginTarget }],
  },
  'update-workbench': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'none',
    assumedApplied: false,
    steady: false,
    swapUntil: true,
    targetKind: 'name',
    updateVerdict: false,
    copy: {
      verb: 'update-workbench',
      labelKey: 'panels.market.update',
      progressKey: 'panels.market.updating',
      toastKey: 'panels.market.toastWorkbenchUpdated',
    },
    activity: [{ kind: 'updating', target: workbenchTarget }],
  },
  'migrate-workbench': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'none',
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'name',
    updateVerdict: false,
    copy: {
      verb: 'migrate-workbench',
      labelKey: 'panels.market.migrateAction',
      progressKey: 'panels.market.migrating',
    },
    activity: [{ kind: 'migrating' }],
  },
  'dismiss-followup': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'none',
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'followup',
    updateVerdict: false,
    copy: {
      verb: 'dismiss-followup',
      labelKey: 'panels.market.dismissFollowUp',
      progressKey: 'panels.market.dismissing',
    },
    activity: [{ kind: 'dismissing' }],
  },
  'ask-agent': {
    confirm: false,
    removalPlaceholder: false,
    readBack: 'none',
    assumedApplied: false,
    steady: false,
    swapUntil: false,
    targetKind: 'unit',
    updateVerdict: false,
    copy: {
      verb: 'update-deps',
      labelKey: 'askAgent.copy',
      progressKey: 'panels.market.working',
    },
    activity: [],
  },
};

export function depsOnlyInstall(row: MarketRow | undefined, action: MarketRowAction): boolean {
  if (action !== 'install' || row === undefined) return false;
  if (row.stateKey === 'panels.market.removed') return false;
  return row.local === true || row.version?.installed !== undefined;
}

function reinstallNeeded(row: MarketRow | undefined): boolean {
  return (
    row?.problem?.kind === 'drift' ||
    row?.stateKey === 'panels.market.pluginVersionMismatch' ||
    row?.state === 'broken' ||
    row?.state === 'unusable'
  );
}

function copyOf(row: MarketRow | undefined, action: MarketRowAction): MarketActionCopy {
  const spec = MARKET_ACTION_SPECS[action];
  if (action === 'install' && depsOnlyInstall(row, action)) return spec.depsInstall ?? spec.copy;
  if (action === 'install-version' && reinstallNeeded(row)) return spec.reinstall ?? spec.copy;
  return spec.copy;
}

function copyOfVariant(action: MarketRowAction, variant?: 'depsInstall' | 'reinstall'): MarketActionCopy {
  const spec = MARKET_ACTION_SPECS[action];
  if (variant === 'depsInstall') return spec.depsInstall ?? spec.copy;
  if (variant === 'reinstall') return spec.reinstall ?? spec.copy;
  return spec.copy;
}

export function actionSpecOf(action: MarketRowAction): MarketActionSpec {
  return MARKET_ACTION_SPECS[action];
}

export function verbOf(action: MarketRowAction): MarketActionVerb {
  return MARKET_ACTION_SPECS[action].copy.verb;
}

export function verbOfAction(row: MarketRow | undefined, action: MarketRowAction): MarketActionVerb {
  return copyOf(row, action).verb;
}

export function actionLabelKey(row: MarketRow | undefined, action: MarketRowAction): string {
  return copyOf(row, action).labelKey;
}

export function progressKeyOf(row: MarketRow | undefined, action: MarketRowAction): string {
  return copyOf(row, action).progressKey;
}

export function toastKeyOf(row: MarketRow | undefined, action: MarketRowAction): string | undefined {
  return copyOf(row, action).toastKey;
}

export function confirmActionsOf(): readonly MarketRowAction[] {
  return (Object.keys(MARKET_ACTION_SPECS) as MarketRowAction[]).filter(
    (action) => MARKET_ACTION_SPECS[action].confirm,
  );
}

export const CONFIRM_ACTIONS = confirmActionsOf();

export function awaitsReadBackOf(
  action: MarketRowAction,
  application: string | undefined,
  version: string | undefined,
): boolean {
  if (application !== 'applied') return false;
  const readBack = MARKET_ACTION_SPECS[action].readBack;
  if (readBack === 'always') return true;
  if (readBack === 'versioned') return version !== undefined;
  return false;
}

export function assumedAppliedOf(action: MarketRowAction): boolean {
  return MARKET_ACTION_SPECS[action].assumedApplied;
}

export function steadyOf(action: MarketRowAction): boolean {
  return MARKET_ACTION_SPECS[action].steady;
}

export function updateVerdictApplies(action: MarketRowAction): boolean {
  return MARKET_ACTION_SPECS[action].updateVerdict;
}

export function actionOfActivity(kind: ActivityKind, target: string): MarketRowAction | undefined {
  const entry = (Object.entries(MARKET_ACTION_SPECS) as [MarketRowAction, MarketActionSpec][]).find(([, spec]) =>
    spec.activity.some((rule) => rule.kind === kind && (rule.target === undefined || rule.target(target))),
  );
  return entry?.[0];
}

export const MARKET_PROGRESS_KEY: Readonly<Record<ActivityKind | 'checking', string>> = {
  installing: MARKET_ACTION_SPECS.install.copy.progressKey,
  'installing-deps': copyOfVariant('install', 'depsInstall').progressKey,
  updating: MARKET_ACTION_SPECS['update-bundle'].copy.progressKey,
  'updating-deps': MARKET_ACTION_SPECS.update.copy.progressKey,
  removing: MARKET_ACTION_SPECS.uninstall.copy.progressKey,
  migrating: MARKET_ACTION_SPECS['migrate-workbench'].copy.progressKey,
  dismissing: MARKET_ACTION_SPECS['dismiss-followup'].copy.progressKey,
  checking: 'panels.market.checking',
};
