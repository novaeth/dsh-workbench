import { MARKET_SNAPSHOT_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { RouteTable } from '@dsh-workbench/shared/host';
import type { MarketJournal } from '@/shared/api/host/market-journal';
import type { VerifyTarget } from './market-verify-routes';

export function marketSnapshotRoutes(
  journal: MarketJournal,
  facts: () => Promise<MarketSnapshotFacts> | MarketSnapshotFacts,
  verify?: (targets: readonly string[]) => Promise<readonly VerifyTarget[]> | readonly VerifyTarget[],
): RouteTable {
  return {
    [MARKET_SNAPSHOT_ROUTE]: async () => {
      const first = journal.snapshot(await facts());
      const pending = [
        ...first.restartRequired.filter((one) => one.state === 'confirming').map((one) => one.target),
        ...first.activity.filter((one) => one.status === 'interrupted').map((one) => one.target),
      ];
      if (verify !== undefined && pending.length > 0) {
        const result = await verify(pending);
        for (const one of result) journal.confirmTarget(one.target, one.installed);
      }
      return { ok: true, ...journal.snapshot(await facts()) };
    },
  };
}
