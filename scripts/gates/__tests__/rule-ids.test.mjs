import { describe, expect, it } from 'vitest';
import { ruleIdFindings, ruleIdGates } from '../rules/rule-ids.mjs';

describe('ruleIdFindings', () => {
  it('跨方言不重号时为空', () => {
    expect(ruleIdFindings({ a: [{ id: 'S1', title: 'A' }], b: [{ id: 'S2', title: 'B' }] })).toEqual([]);
  });

  it('重号时给出 finding，文件仍写 target.mjs', () => {
    const found = ruleIdFindings({
      'core/kernel': [{ id: 'S1', title: 'A' }],
      'core/units': [{ id: 'S1', title: 'B' }],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'scripts/gates/target.mjs', line: 1 });
    expect(found[0].text).toContain('S1');
    expect(found[0].text).toContain('core/kernel');
    expect(found[0].text).toContain('core/units');
    expect(found[0].fix).toContain('换号段');
  });

  it('同组内重号也报，每个重复只报一条', () => {
    const found = ruleIdFindings({ a: [{ id: 'X', title: '1' }, { id: 'X', title: '2' }, { id: 'X', title: '3' }] });
    expect(found).toHaveLength(2);
    expect(found.every((one) => one.text.includes('X'))).toBe(true);
  });

  it('ARCH-IDs gate 提供 run 与 selfTest 且自测过', () => {
    expect(typeof ruleIdGates['ARCH-IDs'].run).toBe('function');
    expect(ruleIdGates['ARCH-IDs'].selfTest()).toBe(true);
  });
});
