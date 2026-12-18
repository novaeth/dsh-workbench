import type { ActivityEntry, ActivityStatus } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { TerminalState } from '../market-rows/market-display-types';
import type { MarketRow } from '../market-rows/market-row-types';

const TERMINAL_OF_STATUS: Partial<Record<ActivityStatus, TerminalState>> = {
  failed: 'failed',
  unconfirmed: 'unconfirmed',
  cancelled: 'cancelled',
  overridden: 'overridden',
};

export function terminalOfEntry(entry: ActivityEntry): TerminalState | undefined {
  if (entry.status === 'succeeded') return entry.result === 'removed' ? 'removed' : 'succeeded';
  return TERMINAL_OF_STATUS[entry.status];
}

export function newestSpecEntryOf(
  row: MarketRow,
  latest: ReadonlyMap<string, ActivityEntry>,
): ActivityEntry | undefined {
  const pkg = row.pkg;
  if (pkg === undefined || pkg === '') return undefined;
  let newest: ActivityEntry | undefined;
  for (const [target, entry] of latest) {
    if (!target.startsWith('spec:') || !target.includes(pkg)) continue;
    if (newest === undefined || entry.startedAt > newest.startedAt) newest = entry;
  }
  return newest;
}
