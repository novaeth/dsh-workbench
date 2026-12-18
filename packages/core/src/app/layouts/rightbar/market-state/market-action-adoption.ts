import type {
  ActivityEntry,
  ActivityKind,
  MarketJournalSnapshot,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRowAction } from '../market-rows/market-rows';
import type { MarketAddTaskSeed } from '../market-detail/market-add-task-types';

export interface MarketActionSeed {
  readonly requestId: string;
  readonly target: string;
  readonly action: MarketRowAction;
  readonly kind: ActivityKind;
  readonly since: number;
  readonly label?: string | undefined;
  readonly pkg?: string | undefined;
}

export function adoptableAddOf(snapshot: MarketJournalSnapshot): MarketAddTaskSeed | null {
  const active = snapshot.activity
    .filter(
      (entry) =>
        (entry.status === 'queued' || entry.status === 'working' || entry.status === 'awaiting-landing') &&
        (entry.kind === 'installing' || entry.kind === 'installing-deps') &&
        entry.target.startsWith('spec:'),
    )
    .sort((left, right) => right.startedAt - left.startedAt);
  const entry = active[0];
  if (entry === undefined) return null;
  const spec = entry.target.slice('spec:'.length).trim();
  if (spec === '') return null;
  return {
    requestId: entry.requestId,
    spec,
    ...(entry.label === undefined ? {} : { name: entry.label }),
    since: entry.startedAt,
  };
}

function actionOfEntry(entry: ActivityEntry): MarketRowAction | undefined {
  if (entry.kind === 'installing' || entry.kind === 'installing-deps') return 'install';
  if (entry.kind === 'updating') {
    if (entry.target === 'workbench:self') return 'update-workbench';
    return entry.target.startsWith('plugin:') ? 'update-plugin' : 'update';
  }
  if (entry.kind === 'updating-deps') {
    return entry.target.startsWith('shared:') ? 'update-dependency' : 'update';
  }
  if (entry.kind === 'removing') {
    return entry.target.startsWith('plugin:') ? 'uninstall-plugin' : 'uninstall';
  }
  if (entry.kind === 'migrating') return 'migrate-workbench';
  if (entry.kind === 'dismissing') return 'dismiss-followup';
  return undefined;
}

export function rowIdOfTarget(target: string): string {
  return target.startsWith('unit:') ? target.slice('unit:'.length) : target;
}

export function adoptableActionsOf(
  snapshot: MarketJournalSnapshot,
  skip: ReadonlySet<string> = new Set(),
): readonly MarketActionSeed[] {
  return snapshot.activity
    .filter((entry) => {
      if (skip.has(entry.requestId)) return false;
      if (
        (entry.kind === 'installing' || entry.kind === 'installing-deps') &&
        entry.target.startsWith('spec:')
      ) {
        return false;
      }
      return entry.status === 'queued' || entry.status === 'working' || entry.status === 'awaiting-landing';
    })
    .sort((left, right) => left.startedAt - right.startedAt)
    .flatMap((entry): MarketActionSeed[] => {
      const action = actionOfEntry(entry);
      if (action === undefined) return [];
      return [
        {
          requestId: entry.requestId,
          target: entry.target,
          action,
          kind: entry.kind,
          since: entry.startedAt,
          ...(entry.label === undefined ? {} : { label: entry.label }),
          ...(entry.target.startsWith('plugin:')
            ? { pkg: entry.target.slice('plugin:'.length) }
            : {}),
        },
      ];
    });
}
