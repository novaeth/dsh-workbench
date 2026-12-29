import type { ActivityKind, MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import { targetKindOf } from './market-target';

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

export type MarketActionConfirm =
  | { readonly kind: 'none' }
  | { readonly kind: 'page' }
  | {
      readonly kind: 'risk';
      readonly titleKey: string;
      readonly detailKey: string;
      readonly acknowledgeKey: string;
      readonly yesKey: string;
    };

export type MarketActionControl = 'button' | 'copy-agent';

export interface MarketActionShape {
  readonly control: MarketActionControl;
  readonly danger: boolean;
  readonly highlight: boolean;
}

export interface MarketActionSpec {
  readonly confirm: MarketActionConfirm;
  readonly shape: MarketActionShape;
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

const pluginTarget = (target: string): boolean => targetKindOf(target) === 'plugin';
const notPluginTarget = (target: string): boolean => !pluginTarget(target);
const sharedTarget = (target: string): boolean => targetKindOf(target) === 'shared';
const notSharedTarget = (target: string): boolean => !sharedTarget(target);
const workbenchTarget = (target: string): boolean => target === 'workbench:self';
const otherUpdatingTarget = (target: string): boolean => target !== 'workbench:self' && !pluginTarget(target);

function copy(
  verb: MarketActionVerb,
  labelKey: string,
  progressKey: string,
  toastKey?: string,
): MarketActionCopy {
  return { verb, labelKey, progressKey, ...(toastKey === undefined ? {} : { toastKey }) };
}

interface SpecOptions {
  readonly confirm?: MarketActionConfirm;
  readonly control?: MarketActionControl;
  readonly danger?: boolean;
  readonly highlight?: boolean;
  readonly removalPlaceholder?: boolean;
  readonly readBack?: MarketActionReadBack;
  readonly assumedApplied?: boolean;
  readonly steady?: boolean;
  readonly swapUntil?: boolean;
  readonly updateVerdict?: boolean;
  readonly depsInstall?: MarketActionCopy;
  readonly reinstall?: MarketActionCopy;
  readonly activity?: readonly MarketActionActivityRule[];
}

function specOf(
  targetKind: MarketActionTargetKind,
  actionCopy: MarketActionCopy,
  options: SpecOptions = {},
): MarketActionSpec {
  return {
    confirm: options.confirm ?? { kind: 'none' },
    shape: {
      control: options.control ?? 'button',
      danger: options.danger ?? false,
      highlight: options.highlight ?? false,
    },
    removalPlaceholder: options.removalPlaceholder ?? false,
    readBack: options.readBack ?? 'none',
    assumedApplied: options.assumedApplied ?? false,
    steady: options.steady ?? false,
    swapUntil: options.swapUntil ?? false,
    targetKind,
    updateVerdict: options.updateVerdict ?? false,
    copy: actionCopy,
    ...(options.depsInstall === undefined ? {} : { depsInstall: options.depsInstall }),
    ...(options.reinstall === undefined ? {} : { reinstall: options.reinstall }),
    activity: options.activity ?? [],
  };
}

function riskConfirmSpecOf(
  targetKind: MarketActionTargetKind,
  actionKey: MarketActionVerb,
  labelKey: string,
  progressKey: string,
  confirm: Extract<MarketActionConfirm, { kind: 'risk' }>,
  activity: MarketActionActivityRule,
): MarketActionSpec {
  return specOf(targetKind, copy(actionKey, labelKey, progressKey), {
    confirm,
    activity: [activity],
  });
}

const INSTALL_COPY = copy(
  'install',
  'panels.market.install',
  'panels.market.installing',
  'panels.market.toastInstalled',
);
const UPDATE_DEPS_COPY = copy(
  'update-deps',
  'panels.market.updateDeps',
  'panels.market.updatingDeps',
  'panels.market.toastDepsUpdated',
);
const UPDATE_COPY = copy(
  'update',
  'panels.market.update',
  'panels.market.updating',
  'panels.market.toastUpdated',
);
const REMOVE_COPY = copy(
  'remove',
  'panels.market.uninstall',
  'panels.market.uninstalling',
  'panels.market.toastUninstalled',
);
const UPDATE_ACTION_OPTIONS: SpecOptions = {
  readBack: 'always',
  assumedApplied: true,
  highlight: true,
};

export const MARKET_ACTION_SPECS: Readonly<Record<MarketRowAction, MarketActionSpec>> = {
  install: specOf('unit', INSTALL_COPY, {
    depsInstall: copy(
      'install-deps',
      'panels.market.installDeps',
      'panels.market.installingDeps',
      'panels.market.toastDepsInstalled',
    ),
    activity: [{ kind: 'installing' }, { kind: 'installing-deps' }],
  }),
  update: specOf('unit', UPDATE_DEPS_COPY, {
    readBack: 'always',
    assumedApplied: true,
    steady: true,
    highlight: true,
    activity: [
      { kind: 'updating', target: otherUpdatingTarget },
      { kind: 'updating-deps', target: notSharedTarget },
    ],
  }),
  'update-bundle': specOf('unit', UPDATE_COPY, {
    readBack: 'versioned',
    assumedApplied: true,
    steady: true,
    updateVerdict: true,
    highlight: true,
  }),
  'install-version': specOf(
    'spec',
    copy(
      'update-version',
      'panels.market.update',
      'panels.market.updating',
      'panels.market.toastUpdated',
    ),
    {
      readBack: 'versioned',
      steady: true,
      highlight: true,
      reinstall: copy(
        'update-version',
        'panels.market.reinstall',
        'panels.market.updating',
        'panels.market.toastReinstalled',
      ),
    },
  ),
  uninstall: specOf('unit', REMOVE_COPY, {
    confirm: { kind: 'page' },
    danger: true,
    removalPlaceholder: true,
    readBack: 'always',
    assumedApplied: true,
    activity: [{ kind: 'removing', target: notPluginTarget }],
  }),
  'remove-bundle': specOf('name', REMOVE_COPY, {
    confirm: { kind: 'page' },
    danger: true,
    removalPlaceholder: true,
    readBack: 'always',
    assumedApplied: true,
  }),
  'update-dependency': specOf('dependency', UPDATE_DEPS_COPY, {
    ...UPDATE_ACTION_OPTIONS,
    activity: [{ kind: 'updating-deps', target: sharedTarget }],
  }),
  'update-plugin': specOf('name', UPDATE_COPY, {
    ...UPDATE_ACTION_OPTIONS,
    activity: [{ kind: 'updating', target: pluginTarget }],
  }),
  'uninstall-plugin': specOf('name', REMOVE_COPY, {
    confirm: { kind: 'page' },
    danger: true,
    readBack: 'always',
    assumedApplied: true,
    activity: [{ kind: 'removing', target: pluginTarget }],
  }),
  'update-workbench': specOf(
    'name',
    copy(
      'update-workbench',
      'panels.market.update',
      'panels.market.updating',
      'panels.market.toastWorkbenchUpdated',
    ),
    {
      swapUntil: true,
      highlight: true,
      activity: [{ kind: 'updating', target: workbenchTarget }],
    },
  ),
  'migrate-workbench': riskConfirmSpecOf(
    'name',
    'migrate-workbench',
    'panels.market.migrateAction',
    'panels.market.migrating',
    {
      kind: 'risk',
      titleKey: 'panels.market.migrateConfirmTitle',
      detailKey: 'panels.market.migrateConfirmDetail',
      acknowledgeKey: 'panels.market.migrateConfirmAck',
      yesKey: 'panels.market.migrateConfirmYes',
    },
    { kind: 'migrating' },
  ),
  'dismiss-followup': riskConfirmSpecOf(
    'followup',
    'dismiss-followup',
    'panels.market.dismissFollowUp',
    'panels.market.dismissing',
    {
      kind: 'risk',
      titleKey: 'panels.market.dismissFollowUpTitle',
      detailKey: 'panels.market.dismissFollowUpDetail',
      acknowledgeKey: 'panels.market.dismissFollowUpAck',
      yesKey: 'panels.market.dismissFollowUpYes',
    },
    { kind: 'dismissing' },
  ),
  'ask-agent': specOf(
    'unit',
    copy('update-deps', 'askAgent.copy', 'panels.market.working'),
    { control: 'copy-agent' },
  ),
};

export function depsOnlyInstall(row: MarketRow | undefined, action: MarketRowAction): boolean {
  return action === 'install' && row !== undefined && row.signals.includes('deps-install');
}

function copyOf(row: MarketRow | undefined, action: MarketRowAction): MarketActionCopy {
  const spec = MARKET_ACTION_SPECS[action];
  if (action === 'install' && depsOnlyInstall(row, action)) return spec.depsInstall ?? spec.copy;
  if (action === 'install-version' && row?.signals.includes('reinstall') === true) {
    return spec.reinstall ?? spec.copy;
  }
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

export function isHighlightAction(action: MarketRowAction): boolean {
  return MARKET_ACTION_SPECS[action].shape.highlight;
}

export function toastKeyOfKind(kind: ActivityKind, target: string): string | undefined {
  if (kind === 'installing') return 'panels.market.toastInstalled';
  if (kind === 'installing-deps') return 'panels.market.toastDepsInstalled';
  if (kind === 'updating') {
    return target === 'workbench:self'
      ? 'panels.market.toastWorkbenchUpdated'
      : 'panels.market.toastUpdated';
  }
  if (kind === 'updating-deps') return 'panels.market.toastDepsUpdated';
  if (kind === 'removing') return 'panels.market.toastUninstalled';
  return undefined;
}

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
  'installing-deps': (MARKET_ACTION_SPECS.install.depsInstall ?? MARKET_ACTION_SPECS.install.copy).progressKey,
  updating: MARKET_ACTION_SPECS['update-bundle'].copy.progressKey,
  'updating-deps': MARKET_ACTION_SPECS.update.copy.progressKey,
  removing: MARKET_ACTION_SPECS.uninstall.copy.progressKey,
  migrating: MARKET_ACTION_SPECS['migrate-workbench'].copy.progressKey,
  dismissing: MARKET_ACTION_SPECS['dismiss-followup'].copy.progressKey,
  checking: 'panels.market.checking',
};
