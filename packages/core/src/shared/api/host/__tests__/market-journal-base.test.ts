import { describe, expect, it } from 'vitest';
import { MarketJournalBase } from '@/shared/api/host/market/market-journal-base';

class TestJournal extends MarketJournalBase {}

describe('journal 持久化基类', () => {
  it('restore 后 snapshot 带 revision/epoch，serialize 可再读', () => {
    const journal = new TestJournal();
    journal.restore(JSON.stringify({ revision: 3, epoch: 'e3', activity: [], reads: [], restartRequired: [] }));
    const snapshot = journal.snapshot(
      { installed: [], versions: [], plugins: [], workbenchVersion: null, selfUpdate: null, capabilities: null },
      100,
    );
    expect(snapshot).toMatchObject({ revision: 4, epoch: 'e3', serverNow: 100, activity: [] });
    expect(JSON.parse(journal.serialize())).toMatchObject({ revision: 4, epoch: 'e3' });
  });
});
