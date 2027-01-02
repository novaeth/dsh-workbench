import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function emptyMarketFacts(): MarketSnapshotFacts {
  return {
    installed: [],
    versions: [],
    plugins: [],
    workbenchVersion: null,
    selfUpdate: null,
    capabilities: null,
  };
}
