import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function latestFailuresOf(
  latest: ReadonlyMap<string, ActivityEntry>,
  rowIdOf: (entry: ActivityEntry) => string,
): ActivityEntry[] {
  const newest = new Map<string, ActivityEntry>();
  for (const entry of latest.values()) {
    const id = rowIdOf(entry);
    const current = newest.get(id);
    if (
      current === undefined ||
      entry.startedAt > current.startedAt ||
      (entry.startedAt === current.startedAt && entry.requestId > current.requestId)
    ) {
      newest.set(id, entry);
    }
  }
  return [...newest.values()].filter((entry) => entry.status === 'failed' || entry.status === 'overridden');
}
