import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyMarketFacts } from '@/shared/api/host/market/market-journal';
import { createMarketJournalStore } from '@/shared/api/host/market/market-journal-store';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('宿主 journal 持久化', () => {
  it('写盘后重新创建会恢复并标 interrupted', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-journal-'));
    dirs.push(root);
    const first = createMarketJournalStore(root);
    first.journal.activity.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    await first.flush();

    const second = createMarketJournalStore(root);
    const snapshot = second.journal.snapshot.snapshot(emptyMarketFacts());
    expect(snapshot.activity[0]).toMatchObject({ requestId: 'r1', status: 'interrupted' });
    expect(snapshot.epoch).not.toBe('e0');
  });
});