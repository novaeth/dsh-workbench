import { describe, expect, it } from 'vitest';
import { createMarketJournal } from '@/shared/api/host/market/market-journal';
import { checkReadProgressOf, probeableModuleOf } from '@/shared/api/host/module/module-version-progress';

describe('模块检查进度', () => {
  it('本地与不走 registry 的模块不算可探测', () => {
    const seam = {} as never;
    expect(probeableModuleOf({ local: true }, seam, 'https://r.example')).toBe(false);
    expect(probeableModuleOf({ fromRegistry: false }, seam, 'https://r.example')).toBe(false);
    expect(probeableModuleOf({}, undefined, 'https://r.example')).toBe(false);
    expect(probeableModuleOf({}, seam, 'https://r.example')).toBe(true);
  });

  it('进度从 0 开始递增，结束时读收官', () => {
    const journal = createMarketJournal();
    const tracked = checkReadProgressOf(journal.reads, 4);
    expect(journal.snapshot.journalSnapshot().reads[0]?.progress).toMatchObject({ done: 0, total: 4 });

    tracked.advance();
    tracked.advance();
    expect(journal.snapshot.journalSnapshot().reads[0]?.progress).toMatchObject({ done: 2, total: 4 });

    tracked.finish();
    expect(journal.snapshot.journalSnapshot().reads[0]?.status).toBe('completed');
  });
});
