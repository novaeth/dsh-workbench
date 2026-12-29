import { messageOf } from '@dsh-workbench/shared/host-internal';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeTextFileAsync } from '@dsh-workbench/shared/host-internal';
import { createMarketJournal, type MarketJournal } from './market-journal';

export interface MarketJournalStore {
  readonly journal: MarketJournal;
  flush(): Promise<void>;
}

export function marketJournalFileOf(root: string): string {
  return join(root, 'market', 'journal.json');
}

export function createMarketJournalStore(root: string): MarketJournalStore {
  const path = marketJournalFileOf(root);
  const journal = createMarketJournal();
  if (existsSync(path)) {
    try {
      journal.snapshot.restore(readFileSync(path, 'utf8'));
    } catch (error) {
      console.warn('[dsh-workbench] market journal unreadable', error);
      journal.snapshot.markUnreadable(messageOf(error));
    }
  }
  journal.snapshot.interrupt();
  journal.snapshot.prune();
  let writing: Promise<void> = Promise.resolve();
  journal.snapshot.subscribe(() => {
    writing = writing
      .then(async () => {
        mkdirSync(dirname(path), { recursive: true });
        await writeTextFileAsync(path, journal.snapshot.serialize());
        journal.snapshot.clearUnreadable();
        journal.snapshot.prune();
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