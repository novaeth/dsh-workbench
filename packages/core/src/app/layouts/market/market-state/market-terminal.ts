import type { ActivityEntry, ActivityStatus } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { Translate } from '@dsh-workbench/shared';
import type { TerminalState } from '../market-rows/market-display-types';
import type { MarketRow } from '../market-rows/market-row-types';
import type { MarketTone } from '../market-rows/market-level';
import { targetKindOf } from './market-target';

export const TERMINAL_KEY: Partial<Record<TerminalState, string>> = {
  failed: 'panels.market.terminalFailed',
  unknown: 'panels.market.terminalUnknown',
  'probe-timeout': 'panels.market.terminalTimeout',
  'restart-required': 'panels.market.terminalRestart',
  unconfirmed: 'panels.market.terminalUnconfirmed',
};

function sameText(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

export function terminalTextOf(
  stateText: string | undefined,
  terminal: TerminalState | undefined,
  t: Translate,
): string | undefined {
  if (terminal === undefined) return undefined;
  const key = TERMINAL_KEY[terminal];
  if (key === undefined) return undefined;
  const text = t(key);
  return stateText !== undefined && sameText(text, stateText) ? undefined : text;
}

export function toneOfTerminal(terminal: TerminalState): MarketTone {
  return terminal === 'failed' ? 'danger' : 'warning';
}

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
    if (targetKindOf(target) !== 'spec' || !target.includes(pkg)) continue;
    if (newest === undefined || entry.startedAt > newest.startedAt) newest = entry;
  }
  return newest;
}
