import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeTextFileAsync } from '@dsh-workbench/shared/host-internal';
import { MarketJournal } from './market-journal';

export interface MarketJournalStore {
  readonly journal: MarketJournal;
  flush(): Promise<void>;
}

export function marketJournalFileOf(root: string): string {
  return join(root, 'market', 'journal.json');
}

export function createMarketJournalStore(root: string): MarketJournalStore {
  const path = marketJournalFileOf(root);
  const journal = new MarketJournal();
  if (existsSync(path)) {
    try {
      journal.restore(readFileSync(path, 'utf8'));
    } catch (error) {
      console.warn('[dsh-workbench] market journal unreadable', error);
      journal.markUnreadable(error instanceof Error ? error.message : String(error));
    }
  }
  journal.interrupt();
  journal.prune();
  let writing: Promise<void> = Promise.resolve();
  journal.subscribe(() => {
    writing = writing
      .then(async () => {
        mkdirSync(dirname(path), { recursive: true });
        await writeTextFileAsync(path, journal.serialize());
        journal.clearUnreadable();
        journal.prune();
      })
      .catch((error) => {
        console.warn('[dsh-workbench] market journal write failed', error);
      });
  });
  return {
    journal,
    flush: () => writing,
  };
}