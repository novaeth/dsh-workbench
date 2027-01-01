import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function mergeMarketSnapshot(
  base: MarketSnapshot,
  journal: MarketJournalSnapshot | undefined,
): MarketSnapshot {
  if (journal === undefined || journal.epoch !== base.epoch || journal.revision <= base.revision) return base;
  return {
    revision: journal.revision,
    epoch: journal.epoch,
    serverNow: journal.serverNow,
    facts: base.facts,
    activity: journal.activity,
    reads: journal.reads,
    restartRequired: journal.restartRequired,
    ...(journal.journalError === undefined ? {} : { journalError: journal.journalError }),
  };
}
