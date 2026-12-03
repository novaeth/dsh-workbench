import type { ActivityKind } from '@dsh-workbench/shared/contract/protocol/market-activity';

export const CONFIRM_ACTIONS = ['uninstall', 'remove-bundle', 'uninstall-plugin'] as const;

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
