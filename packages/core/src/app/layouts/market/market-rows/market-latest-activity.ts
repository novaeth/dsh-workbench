import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function newestActivityOf<T extends Pick<ActivityEntry, 'startedAt' | 'requestId'>>(
  entries: Iterable<T>,
  keyOf: (entry: T) => string,
): Map<string, T> {
  const newest = new Map<string, T>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const current = newest.get(key);
    if (
      current === undefined ||
      entry.startedAt > current.startedAt ||
      (entry.startedAt === current.startedAt && entry.requestId > current.requestId)
    ) {
      newest.set(key, entry);
    }
  }
  return newest;
}
