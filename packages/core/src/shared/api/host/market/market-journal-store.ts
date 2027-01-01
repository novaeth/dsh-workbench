import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeTextFileAsync } from '@dsh-workbench/shared/host-internal/runtime';
import { createMarketJournal, type MarketJournal } from './market-journal';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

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
  const store = journal.store;
  if (existsSync(path)) {
    try {
      store.restore(readFileSync(path, 'utf8'));
    } catch (error) {
      console.warn(logLineOf('market journal unreadable'), error);
      store.markUnreadable(messageOf(error));
    }
  }
  store.interrupt();
  store.prune();
  let writing: Promise<void> = Promise.resolve();
  store.subscribe(() => {
    writing = writing
      .then(async () => {
        mkdirSync(dirname(path), { recursive: true });
        await writeTextFileAsync(path, store.serialize());
        store.clearUnreadable();
        store.prune();
      })
      .catch((error) => {
        console.warn(logLineOf('market journal write failed'), error);
      });
  });
  return {
    journal,
    flush: () => writing,
  };
}