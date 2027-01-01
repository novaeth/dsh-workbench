import type { ActivityKind, MarketJournalSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRowAction } from '../market-rows/market-rows';
import type { MarketAddTaskSeed } from '../market-detail/market-add-task-types';
import { actionOfActivity } from './market-action-spec';
import { pluginPkgOfTarget, specOfTarget, targetKindOf } from './market-target';

const LIVE_STATUS: readonly string[] = ['queued', 'working', 'awaiting-landing'];

function liveInstallOf(entry: MarketJournalSnapshot['activity'][number]): boolean {
  return (
    LIVE_STATUS.includes(entry.status) &&
    (entry.kind === 'installing' || entry.kind === 'installing-deps') &&
    targetKindOf(entry.target) === 'spec'
  );
}

export interface MarketActionSeed {
  readonly requestId: string;
  readonly target: string;
  readonly action: MarketRowAction;
  readonly kind: ActivityKind;
  readonly since: number;
  readonly label?: string | undefined;
  readonly pkg?: string | undefined;
  readonly origin?: string | undefined;
}

export function adoptableAddOf(snapshot: MarketJournalSnapshot): MarketAddTaskSeed | null {
  const active = snapshot.activity
    .filter(liveInstallOf)
    .sort((left, right) => right.startedAt - left.startedAt);
  const entry = active[0];
  if (entry === undefined) return null;
  const spec = specOfTarget(entry.target);
  if (spec === undefined) return null;
  return {
    requestId: entry.requestId,
    spec,
    ...(entry.label === undefined ? {} : { name: entry.label }),
    since: entry.startedAt,
  };
}

export function adoptableActionsOf(
  snapshot: MarketJournalSnapshot,
  skip: ReadonlySet<string> = new Set(),
): readonly MarketActionSeed[] {
  return snapshot.activity
    .filter((entry) => {
      if (skip.has(entry.requestId)) return false;
      if (liveInstallOf(entry)) return false;
      return LIVE_STATUS.includes(entry.status);
    })
    .sort((left, right) => left.startedAt - right.startedAt)
    .flatMap((entry): MarketActionSeed[] => {
      const action = actionOfActivity(entry.kind, entry.target);
      if (action === undefined) return [];
      const pkg = pluginPkgOfTarget(entry.target);
      return [
        {
          requestId: entry.requestId,
          target: entry.target,
          action,
          kind: entry.kind,
          since: entry.startedAt,
          ...(entry.label === undefined ? {} : { label: entry.label }),
          ...(pkg === undefined ? {} : { pkg }),
          ...(entry.origin === undefined ? {} : { origin: entry.origin }),
        },
      ];
    });
}
