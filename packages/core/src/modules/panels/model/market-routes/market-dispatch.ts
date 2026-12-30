import type { ProvisionRequest } from '@dsh-workbench/shared/host-internal/supply';
import type { MarketWriter } from '../market-write/intent';
import { MARKET_WRITE_BINDINGS, type ProvisionResult } from '../market-write/actions';

export type { ProvisionResult } from '../market-write/actions';

export async function dispatchMarket(
  market: MarketWriter,
  request: ProvisionRequest,
): Promise<ProvisionResult> {
  return MARKET_WRITE_BINDINGS[request.action].dispatch(market, request);
}
