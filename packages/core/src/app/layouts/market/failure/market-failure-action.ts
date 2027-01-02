import type { ActivityKind } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { targetNameOf, type Translate } from '@dsh-workbench/shared';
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

function failureWithActionOf(kind: ActivityKind, name: string, message: string, t: Translate): string {
  return t('panels.market.failure.withAction', { action: t(ACTION_KEY[kind]), name, reason: message });
}

export function failureFactOf(failure: MarketFailure, t: Translate): string {
  const name = failure.target === undefined ? undefined : targetNameOf(failure.target);
  if (failure.kind === undefined || name === undefined || failure.message === '') return failure.message;
  return failureWithActionOf(failure.kind, name, failure.message, t);
}
