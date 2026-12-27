import { finalizeRow, type MarketRowSeed } from '../market-rows/market-row-projection';
import type { MarketRow } from '../market-rows/market-row-types';

export function rowOf(seed: Partial<MarketRowSeed> & { readonly id: string }): MarketRow {
  const { id, titleKey = id, state = 'installed', ...rest } = seed;
  return finalizeRow({
    id,
    titleKey,
    state,
    canInstall: false,
    canUpdate: false,
    canUninstall: false,
    updateFix: false,
    updateDependency: false,
    askAgent: false,
    installDeps: false,
    removeViaBundle: false,
    broken: false,
    ...rest,
  });
}
