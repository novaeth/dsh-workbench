import { sharedNameOfTarget } from '@dsh-workbench/shared/host-internal/base';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function sharedTargetLandedOf(facts: MarketSnapshotFacts, target: string): boolean {
  const name = sharedNameOfTarget(target);
  if (name === undefined || name === '') return false;
  if (facts.capabilities === null) return false;
  for (const capability of Object.values(facts.capabilities)) {
    for (const need of capability.needs) {
      if (need.name === name && need.status !== 'ok') return false;
    }
  }
  for (const plugin of facts.plugins) {
    if (plugin.name !== name && plugin.pkg !== name) continue;
    if (plugin.broken === true) return false;
    if (
      plugin.installed !== undefined &&
      plugin.latest !== undefined &&
      isNewerVersion(plugin.latest, plugin.installed)
    ) {
      return false;
    }
  }
  return true;
}
