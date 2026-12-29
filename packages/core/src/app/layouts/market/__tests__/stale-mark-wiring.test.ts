import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';
const zh = dictionaries.zh as Record<string, string>;

describe('旧数据的说明不再单独占一行', () => {
  it('★ 词条已经删掉', () => {
    expect(zh['panels.staleNote']).toBeUndefined();
    expect(zh['panels.discover.stale']).toBeUndefined();
    expect(zh['panels.refreshFailedTip']).toBeUndefined();
  });
});
