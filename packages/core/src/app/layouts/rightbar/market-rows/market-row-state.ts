import type { Translate } from '@dsh-workbench/shared';

export type SharedState =
  | 'checking'
  | 'installed'
  | 'outdated'
  | 'unsatisfied'
  | 'missing'
  | 'unchecked';

export type MarketState =
  | 'checking'
  | 'installed'
  | 'inactive'
  | 'unusable'
  | 'broken'
  | 'unsupported'
  | 'outdated'
  | 'needs-update'
  | 'older-on-disk'
  | 'pending-restart'
  | 'pending-followup'
  | 'missing'
  | 'unchecked'
  | 'unknown'
  | 'blocked';

export type MarketRowToken =
  | MarketState
  | 'startupFailed'
  | 'removed'
  | 'cannotInstall'
  | 'notInstalled'
  | 'notLoaded'
  | 'pluginVersionMismatch'
  | 'moduleOutdated'
  | 'depsHaveUpdate'
  | 'pluginBrokenShort'
  | 'pendingRestartState'
  | 'sharedOk'
  | 'sharedOutdated'
  | 'sharedUnsatisfied'
  | 'sharedMissing';

const CORE_STATE_KEY: Readonly<Record<Exclude<MarketRowToken, `shared${string}`>, string>> = {
  checking: 'panels.market.checking',
  installed: 'panels.market.installed',
  inactive: 'panels.market.notActive',
  unusable: 'panels.market.notUsable',
  broken: 'panels.market.broken',
  unsupported: 'panels.market.notUsable',
  outdated: 'panels.market.moduleOutdated',
  'needs-update': 'panels.market.needsUpdate',
  'older-on-disk': 'panels.market.olderOnDisk',
  'pending-restart': 'panels.market.pendingRestart',
  'pending-followup': 'panels.market.pendingFollowUp',
  missing: 'panels.market.missing',
  unchecked: 'panels.market.unchecked',
  unknown: 'panels.market.unchecked',
  blocked: 'panels.market.dshIncompatible',
  startupFailed: 'panels.market.startupFailed',
  removed: 'panels.market.removed',
  cannotInstall: 'panels.market.cannotInstall',
  notInstalled: 'panels.market.notInstalled',
  notLoaded: 'panels.market.notLoaded',
  pluginVersionMismatch: 'panels.market.pluginVersionMismatch',
  moduleOutdated: 'panels.market.moduleOutdated',
  depsHaveUpdate: 'panels.market.depsHaveUpdate',
  pluginBrokenShort: 'panels.market.pluginBrokenShort',
  pendingRestartState: 'panels.market.pendingRestartState',
};

export const MARKET_STATE_KEY: Readonly<Record<MarketRowToken, string>> = {
  ...CORE_STATE_KEY,
  sharedOk: 'panels.market.sharedOk',
  sharedOutdated: 'panels.market.sharedOutdated',
  sharedUnsatisfied: 'panels.market.sharedUnsatisfied',
  sharedMissing: 'panels.market.sharedMissing',
};

const SHARED_STATE_TOKEN: Readonly<Record<SharedState, MarketRowToken>> = {
  checking: 'checking',
  installed: 'sharedOk',
  outdated: 'sharedOutdated',
  unsatisfied: 'sharedUnsatisfied',
  missing: 'sharedMissing',
  unchecked: 'unchecked',
};

export function sharedStateTextOf(state: SharedState, t: Translate): string {
  return t(MARKET_STATE_KEY[SHARED_STATE_TOKEN[state]]);
}

export function stateTextOf(
  row: { readonly state: MarketState; readonly stateToken?: MarketRowToken | undefined },
  t: Translate,
): string {
  return t(MARKET_STATE_KEY[row.stateToken ?? row.state]);
}
