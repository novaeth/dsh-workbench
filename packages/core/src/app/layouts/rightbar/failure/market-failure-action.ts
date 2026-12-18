import type { ActivityKind } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { Translate } from '@dsh-workbench/shared';
import type { MarketFailure } from '../market-rows/market-row-types';

const ACTION_KEY: Readonly<Record<ActivityKind, string>> = {
  installing: 'panels.market.failure.action.install',
  'installing-deps': 'panels.market.failure.action.installDeps',
  updating: 'panels.market.failure.action.update',
  'updating-deps': 'panels.market.failure.action.updateDeps',
  removing: 'panels.market.failure.action.remove',
  migrating: 'panels.market.failure.action.migrate',
  dismissing: 'panels.market.failure.action.update',
};

function nameOfTarget(target: string | undefined): string | undefined {
  if (target === undefined) return undefined;
  const parts = target.split(':');
  const name = parts[parts.length - 1]?.trim() ?? '';
  return name === '' ? undefined : name;
}

export function failureFactOf(failure: MarketFailure, t: Translate): string {
  const name = nameOfTarget(failure.target);
  if (failure.kind === undefined || name === undefined || failure.message === '') return failure.message;
  return t('panels.market.failure.withAction', {
    action: t(ACTION_KEY[failure.kind]),
    name,
    reason: failure.message,
  });
}
