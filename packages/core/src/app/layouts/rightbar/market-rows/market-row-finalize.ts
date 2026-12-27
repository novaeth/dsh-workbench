import type { CapabilityPayload, MarketDecision } from '@dsh-workbench/shared';
import { hostLabel } from '../../host-requirement';
import { MARKET_STATE_KEY, noticeKeyOf } from './market-level';
import type {
  MarketRow,
  MarketRowAction,
  MarketRowKind,
  MarketRowSignal,
  ModuleUpdate,
} from './market-row-types';

export type MarketRowSeed = Omit<MarketRow, 'actions' | 'signals' | 'kind'> & {
  readonly kind?: MarketRowKind;
  readonly canInstall: boolean;
  readonly canUpdate: boolean;
  readonly canUninstall: boolean;
  readonly updateFix: boolean;
  readonly updateDependency: boolean;
  readonly askAgent: boolean;
  readonly installDeps: boolean;
  readonly removeViaBundle: boolean;
  readonly broken: boolean;
  readonly confirmRetry?: boolean;
};

const SEEDS = new WeakMap<MarketRow, MarketRowSeed>();

function actionsOf(seed: MarketRowSeed): MarketRowAction[] {
  const kind = seed.kind ?? 'module';
  if (kind === 'workbench') {
    if (seed.followUp !== undefined && seed.state === 'pending-followup') {
      return seed.followUp.hard ? ['migrate-workbench'] : ['migrate-workbench', 'dismiss-followup'];
    }
    return seed.canUpdate ? ['update-workbench'] : [];
  }
  const handoffOnly = seed.askAgent && seed.stateKey === 'panels.market.notLoaded';
  if (kind === 'plugin') {
    return [
      ...(seed.canUpdate ? (['update-plugin'] as const) : []),
      ...(seed.canUninstall ? (['uninstall-plugin'] as const) : []),
    ];
  }
  return [
    ...(seed.canInstall || seed.installDeps ? (['install'] as const) : []),
    ...(seed.reinstall !== undefined
      ? (['install-version'] as const)
      : seed.moduleUpdate === undefined
        ? seed.askAgent
          ? (['ask-agent'] as const)
          : seed.canUpdate
            ? [seed.updateDependency ? ('update-dependency' as const) : ('update' as const)]
            : []
        : seed.moduleUpdate.blocked === undefined
          ? [
              seed.market === undefined || seed.pkg === undefined
                ? ('update-bundle' as const)
                : ('install-version' as const),
            ]
          : []),
    ...(seed.canUninstall && !handoffOnly
      ? [seed.removeViaBundle ? ('remove-bundle' as const) : ('uninstall' as const)]
      : []),
  ];
}

function signalsOf(seed: MarketRowSeed): MarketRowSignal[] {
  const kind = seed.kind ?? 'module';
  const signals: MarketRowSignal[] = [];
  const unusable =
    seed.level === 'unusable' ||
    seed.state === 'unusable' ||
    seed.state === 'unsupported' ||
    seed.state === 'broken' ||
    seed.state === 'blocked' ||
    seed.broken ||
    (seed.problem !== undefined && seed.problem.kind !== 'self-update');
  if (unusable) signals.push('unusable');
  if (seed.updateFix) signals.push('fixable');
  if (seed.stateKey === 'panels.market.pluginVersionMismatch') signals.push('needs-reinstall');
  if (
    seed.state === 'older-on-disk' ||
    seed.noticeKey === 'panels.market.notice.needsWorkbench' ||
    seed.noticeKey === 'panels.market.notice.needsWorkbenchVersion'
  ) {
    signals.push('needs-workbench-update');
  }
  if (kind === 'workbench' && seed.state === 'pending-restart') signals.push('pending-restart');
  if (seed.followUp !== undefined || seed.state === 'pending-followup') signals.push('pending-follow-up');
  if (seed.state === 'unchecked' || seed.state === 'unknown') signals.push('unchecked');
  if (
    seed.state === 'outdated' ||
    seed.stateKey === 'panels.market.moduleOutdated' ||
    (seed.state === 'installed' && seed.updateFix)
  ) {
    signals.push('has-new');
  }
  if (seed.stateKey === 'panels.market.removed') signals.push('removed');
  if (seed.askAgent && seed.stateKey === 'panels.market.notLoaded') signals.push('handoff-only');
  if (
    seed.stateKey !== 'panels.market.removed' &&
    (seed.local === true || seed.version?.installed !== undefined)
  ) {
    signals.push('deps-install');
  }
  if (
    seed.problem?.kind === 'drift' ||
    seed.stateKey === 'panels.market.pluginVersionMismatch' ||
    seed.state === 'broken' ||
    seed.state === 'unusable'
  ) {
    signals.push('reinstall');
  }
  if (seed.confirmRetry === true) signals.push('retry');
  return signals;
}

export function finalizeRow(seed: MarketRowSeed): MarketRow {
  const {
    canInstall: _canInstall,
    canUpdate: _canUpdate,
    canUninstall: _canUninstall,
    updateFix: _updateFix,
    updateDependency: _updateDependency,
    askAgent: _askAgent,
    installDeps: _installDeps,
    removeViaBundle: _removeViaBundle,
    broken: _broken,
    confirmRetry: _confirmRetry,
    ...fields
  } = seed;
  const row: MarketRow = {
    ...fields,
    kind: seed.kind ?? 'module',
    actions: actionsOf(seed),
    signals: signalsOf(seed),
  };
  SEEDS.set(row, seed);
  return row;
}

function seedOf(row: MarketRow): MarketRowSeed {
  const stored = SEEDS.get(row);
  if (stored !== undefined) return stored;
  const updateActions = row.actions.some(
    (action) =>
      action === 'update' ||
      action === 'update-bundle' ||
      action === 'install-version' ||
      action === 'update-dependency' ||
      action === 'update-plugin' ||
      action === 'update-workbench',
  );
  return {
    ...row,
    kind: row.kind ?? 'module',
    canInstall: row.actions.includes('install') && !row.signals.includes('deps-install'),
    canUpdate: updateActions,
    canUninstall:
      row.actions.includes('uninstall') ||
      row.actions.includes('remove-bundle') ||
      row.actions.includes('uninstall-plugin') ||
      row.signals.includes('handoff-only'),
    updateFix: row.signals.includes('fixable'),
    updateDependency: row.actions.includes('update-dependency'),
    askAgent: row.actions.includes('ask-agent'),
    installDeps: row.actions.includes('install') && row.signals.includes('deps-install'),
    removeViaBundle: row.actions.includes('remove-bundle'),
    broken:
      row.signals.includes('unusable') &&
      row.level !== 'unusable' &&
      row.state !== 'unusable' &&
      row.state !== 'unsupported' &&
      row.state !== 'broken' &&
      row.state !== 'blocked' &&
      row.problem === undefined,
    confirmRetry: row.signals.includes('retry'),
  };
}

export function checkingRow(row: MarketRow): MarketRow {
  if (row.state !== 'unknown') return row;
  return finalizeRow({
    ...seedOf(row),
    state: 'checking',
    stateKey: MARKET_STATE_KEY.checking,
    hint: undefined,
    note: undefined,
  });
}

export function restartRequiredRow(row: MarketRow): MarketRow {
  const { reinstall: _reinstall, moduleUpdate: _moduleUpdate, ...rest } = seedOf(row);
  return finalizeRow({
    ...rest,
    state: 'inactive',
    level: 'attention',
    stateKey: MARKET_STATE_KEY.inactive,
    canUpdate: false,
    updateDependency: false,
    dependencyIds: [],
  });
}

export function removedRow(row: MarketRow): MarketRow {
  const { level: _level, ...rest } = seedOf(row);
  return finalizeRow({ ...rest, state: 'missing', stateKey: 'panels.market.removed' });
}

export function unconfirmedRow(row: MarketRow): MarketRow {
  const { stateKey: _stateKey, note: _note, level: _level, ...rest } = seedOf(row);
  return finalizeRow({ ...rest, state: 'unknown', confirmRetry: true });
}

function noticeParamsOf(
  decision: MarketDecision | undefined,
): Readonly<Record<string, string>> | undefined {
  if (decision?.noticeParams === undefined) return undefined;
  return decision.notices[0] === 'version-needs-host'
    ? { ...decision.noticeParams, host: hostLabel() }
    : decision.noticeParams;
}

function displayKeyOf(decision: MarketDecision | undefined): string | undefined {
  if (decision?.status === 'update-available') return 'panels.market.moduleOutdated';
  if (decision?.status === 'deps-newer') return 'panels.market.depsHaveUpdate';
  return undefined;
}

function dependencyIdsOf(capability: CapabilityPayload | undefined): readonly string[] {
  return (capability?.needs ?? [])
    .filter(
      (need) =>
        (need.status === 'outdated' || need.status === 'unsatisfied') &&
        (need.command !== undefined || need.release === true),
    )
    .map((need) => need.id);
}

export function decisionFieldsOf(
  decision: MarketDecision,
  capability: CapabilityPayload | undefined,
) {
  const updateDependency = decision.fix.action === 'update-dep';
  return {
    noticeKey: noticeKeyOf(decision),
    noticeParams: noticeParamsOf(decision),
    displayKey: displayKeyOf(decision),
    updateDependency,
    dependencyIds: updateDependency ? dependencyIdsOf(capability) : [],
    updateFix: decision.fix.action === 'update' || decision.fix.action === 'update-dep',
    askAgent: decision.fix.action === 'ask-agent' && decision.status !== 'mount-failed',
    installDeps: decision.fix.action === 'install-dep',
  };
}

export function moduleUpdateOf(facts: {
  readonly installed: string | undefined;
  readonly latest: string | undefined;
  readonly blocked?: ModuleUpdate['blocked'] | undefined;
  readonly market?: ModuleUpdate['market'] | undefined;
  readonly versions?: ModuleUpdate['versions'] | undefined;
  readonly pkg?: string | undefined;
  readonly spec?: string | undefined;
  readonly registry?: string | undefined;
}): ModuleUpdate | undefined {
  const { installed, latest } = facts;
  if (installed === undefined || latest === undefined || latest === installed) return undefined;
  return {
    installed,
    latest,
    ...(facts.blocked === undefined ? {} : { blocked: facts.blocked }),
    ...(facts.market === undefined ? {} : { market: facts.market }),
    ...(facts.versions === undefined ? {} : { versions: facts.versions }),
    ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }),
    ...(facts.spec === undefined ? {} : { spec: facts.spec }),
    ...(facts.registry === undefined ? {} : { registry: facts.registry }),
  };
}
