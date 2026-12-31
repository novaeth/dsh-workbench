import { describe, expect, it } from 'vitest';
import { isUnitId, unitIdProblemOf } from '../unit/unit-id.js';

describe('unit-id · 单元 id 形状规则单一 owner', () => {
  it('小写字母开头，只含小写字母 / 数字 / 连字符', () => {
    for (const good of ['a', 'demo', 'a-b-c', 'a1', 'x-2-y']) expect(isUnitId(good)).toBe(true);
    for (const bad of ['', 'Demo', '1a', 'a_b', 'a b', '-a', 'a.b', ' demo', null, undefined, 3]) {
      expect(isUnitId(bad)).toBe(false);
    }
  });

  it('文案唯一口径：带原值与期望形状，合法时为 undefined', () => {
    expect(unitIdProblemOf('demo')).toBeUndefined();
    expect(unitIdProblemOf('Not A Unit')).toBe(
      'unit 要是小写字母开头的标识符（只含小写字母、数字、连字符），现在是 "Not A Unit"',
    );
    expect(unitIdProblemOf(7)).toContain('现在是 7');
  });
});
