import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { MARKET_JOURNAL_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournal } from '@/shared/api/host/market/market-journal';
import { createMarketJournalStore } from '@/shared/api/host/market/market-journal-store';
import { providePort } from '@/kernel/host/host-ports';

export interface MarketJournalWireInput {
  readonly ctx: DshHostContext;
  readonly bumpFacts?: ((facts: readonly string[]) => void) | undefined;
}

export function wireMarketJournal(input: MarketJournalWireInput): MarketJournal {
  const journal = createMarketJournalStore(workbenchRoot()).journal;
  providePort(input.ctx, MARKET_JOURNAL_SERVICE, journal);
  input.ctx.effect?.(
    () =>
      journal.store.subscribe((reason) =>
        input.bumpFacts?.(reason === 'progress' ? [MARKET_JOURNAL_FACT] : [MARKET_FACT, MARKET_JOURNAL_FACT]),
      ),
    'panels: 市场 journal 变了就记市场事实',
  );
  return journal;
}
