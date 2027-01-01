import { describe, expect, it } from 'vitest';
import { exemptionFilesOf, exemptionProblemsOf, staleExemptionsOf } from '../selfcheck/lib.mjs';

describe('selfcheck 豁免表', () => {
  it('按真实命中的 file + binding 判定过期', () => {
    const rows = [
      { file: 'a.ts', binding: 'alpha', why: '类型旗标' },
      { file: 'a.ts', binding: 'beta', why: '即将过期' },
      { file: 'b.ts', binding: '*', why: '整文件例外' },
    ];
    const stale = staleExemptionsOf(rows, [
      { file: 'a.ts', binding: 'alpha' },
      { file: 'c.ts', binding: 'gamma' },
    ]);
    expect(stale.map((row) => `${row.file}|${row.binding}`)).toEqual(['a.ts|beta', 'b.ts|*']);
  });

  it('通配绑定只要有同文件命中就算有效', () => {
    const rows = [{ file: 'b.ts', binding: '*', why: '整文件例外' }];
    expect(staleExemptionsOf(rows, [{ file: 'b.ts', binding: 'anything' }])).toEqual([]);
    expect(exemptionProblemsOf(rows, [])).toEqual([
      '豁免未命中真实绑定：b.ts *（整文件例外）',
    ]);
  });

  it('豁免文件集合按行提取去重', () => {
    expect([...exemptionFilesOf([{ file: 'a.ts' }, { file: 'a.ts' }, { file: 'b.ts' }])]).toEqual(['a.ts', 'b.ts']);
  });
});
