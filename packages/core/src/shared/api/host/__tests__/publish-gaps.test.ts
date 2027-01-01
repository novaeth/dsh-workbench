import { describe, expect, it } from 'vitest';
import { publishGapsOf } from '../publish/publish-gaps';

describe('发布就绪：缺口矩阵', () => {
  const base = { target: 'market', gatesOn: true, category: '', acceptance: undefined } as const;

  it('四类缺口按固定顺序给出：gate / category / changelog / acceptance', () => {
    expect(
      publishGapsOf({ ...base, changelog: { version: '1.0.0', missing: true } }),
    ).toEqual([
      { kind: 'gate' },
      { kind: 'category' },
      { kind: 'changelog', version: '1.0.0' },
      { kind: 'acceptance', state: 'missing', checked: 0, total: 0 },
    ]);
  });

  it('非市场出口不查分类；门禁关着不查 gate；已有更新日志不算缺口', () => {
    expect(
      publishGapsOf({
        target: 'team',
        gatesOn: false,
        category: '',
        changelog: { version: '1.0.0', text: '## 1.0.0' },
        acceptance: { checked: 2, total: 2 },
      }),
    ).toEqual([]);
  });

  it('验收三态：空清单 / 未勾完 / 已勾完', () => {
    expect(
      publishGapsOf({ target: 'team', gatesOn: false, acceptance: { checked: 0, total: 0 } }),
    ).toEqual([{ kind: 'acceptance', state: 'empty', checked: 0, total: 0 }]);
    expect(
      publishGapsOf({ target: 'team', gatesOn: false, acceptance: { checked: 1, total: 3 } }),
    ).toEqual([{ kind: 'acceptance', state: 'incomplete', checked: 1, total: 3 }]);
    expect(publishGapsOf({ target: 'team', gatesOn: false, acceptance: { checked: 3, total: 3 } })).toEqual([]);
  });
});
