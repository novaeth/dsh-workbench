import { randomUUID } from 'node:crypto';
import { param } from '@dsh-workbench/shared/host';
import { MARKET_VERIFY_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { RouteTable } from '@dsh-workbench/shared/host';
import type { MarketJournal } from '@/shared/api/host/market-journal';

export interface VerifyTarget {
  readonly target: string;
  readonly installed: boolean;
  readonly usable?: boolean;
}

export function marketVerifyRoutes(
  journal: MarketJournal,
  verify: (targets: readonly string[]) => Promise<readonly VerifyTarget[]> | readonly VerifyTarget[],
): RouteTable {
  return {
    [MARKET_VERIFY_ROUTE]: async (search) => {
      const targets = (param(search, 'targets') ?? '')
        .split(',')
        .map((one) => one.trim())
        .filter((one) => one !== '');
      const readId = randomUUID();
      journal.readStart({ readId, purpose: 'verification', scope: { mode: 'targets', targets } });
      try {
        const result = await verify(targets);
        const confirmed = result.length > 0 && result.every((one) => one.installed);
        journal.readComplete(readId, confirmed ? 'confirmed' : 'not-installed');
        for (const one of result) journal.confirmTarget(one.target, one.installed);
        return { ok: true, targets: result };
      } catch (error) {
        journal.readFailed(readId, 'probe-error');
        throw error;
      }
    },
  };
}
