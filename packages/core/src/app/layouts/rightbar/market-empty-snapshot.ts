import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function emptyMarketSnapshot(): MarketSnapshot {
  return {
    revision: 0,
    epoch: 'e0',
    serverNow: 0,
    facts: {
      installed: [],
      versions: [],
      plugins: [],
      workbenchVersion: null,
      selfUpdate: null,
      capabilities: null,
    },
    activity: [],
    reads: [],
    restartRequired: [],
  };
}
