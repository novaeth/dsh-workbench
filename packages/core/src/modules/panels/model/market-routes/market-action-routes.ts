import { MARKET_ACTION_ROUTE, TERMINAL_STATUSES } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketActionState } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { RouteTable } from '@dsh-workbench/shared/host-internal';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketActivityFace } from '@/shared/api/host/market/market-journal';

function stateOf(entry: ActivityEntry | undefined): MarketActionState {
  if (entry === undefined) return 'unknown';
  return TERMINAL_STATUSES.has(entry.status) ? 'settled' : 'in-flight';
}

export function marketActionRoutes(journal: MarketActivityFace): RouteTable {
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