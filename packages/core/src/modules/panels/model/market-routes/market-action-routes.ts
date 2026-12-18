import { MARKET_ACTION_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketActionState } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { RouteTable } from '@dsh-workbench/shared/host';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketJournal } from '@/shared/api/host/market/market-journal';
import { TERMINAL_STATUSES } from '@/shared/api/host/market/market-journal-kit';

function stateOf(entry: ActivityEntry | undefined): MarketActionState {
  if (entry === undefined) return 'unknown';
  return TERMINAL_STATUSES.has(entry.status) ? 'settled' : 'in-flight';
}

export function marketActionRoutes(journal: MarketJournal): RouteTable {
  return {
    [MARKET_ACTION_ROUTE]: (search?: URLSearchParams) => {
      const requestId = search?.get('requestId') ?? '';
      const entry = requestId === '' ? undefined : journal.activityOf(requestId);
      return {
        ok: true,
        state: stateOf(entry),
        ...(entry === undefined ? {} : { entry }),
      };
    },
  };
}