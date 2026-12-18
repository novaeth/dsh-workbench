import type { ActivityKind, MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRowAction } from '../market-rows/market-row-types';

export const CONFIRM_ACTIONS = ['uninstall', 'remove-bundle', 'uninstall-plugin'] as const;

const ACTION_VERB: Readonly<Record<MarketRowAction, MarketActionVerb>> = {
  install: 'install',
  update: 'update-deps',
  'update-bundle': 'update',
  'install-version': 'update-version',
  'remove-bundle': 'remove',
  uninstall: 'remove',
  'update-dependency': 'update-deps',
  'update-plugin': 'update',
  'uninstall-plugin': 'remove',
  'update-workbench': 'update-workbench',
  'migrate-workbench': 'migrate-workbench',
  'dismiss-followup': 'dismiss-followup',
  'ask-agent': 'update-deps',
};

export function verbOf(action: MarketRowAction): MarketActionVerb {
  return ACTION_VERB[action];
}

export const MARKET_PROGRESS_KEY: Readonly<Record<ActivityKind | 'checking', string>> = {
  installing: 'panels.market.installing',
  'installing-deps': 'panels.market.installingDeps',
  updating: 'panels.market.updating',
  'updating-deps': 'panels.market.updatingDeps',
  removing: 'panels.market.uninstalling',
  migrating: 'panels.market.migrating',
  dismissing: 'panels.market.inProgress',
  checking: 'panels.market.checking',
};
