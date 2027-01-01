import { describe, expect, it } from 'vitest';
import { planChecks } from '../../../module-tools/scripts/selfcheck/selfcheck-run.mjs';

const checkOf = (title, needs, provides, extra = {}) => ({ title, needs, provides, run: () => {}, ...extra });

describe('selfcheck planChecks', () => {
  it('不声明依赖时保持原有顺序', () => {
    const checks = [checkOf('a'), checkOf('b'), checkOf('c')];
    const plan = planChecks(checks);
    expect(plan.blocked).toEqual([]);
    expect(plan.ordered.map((one) => one.title)).toEqual(['a', 'b', 'c']);
  });

  it('按 provides/needs 把写方排在读方前面', () => {
    const checks = [
      checkOf('读', ['value'], undefined),
      checkOf('无关', undefined, undefined),
      checkOf('写', undefined, ['value']),
    ];
    const plan = planChecks(checks);
    expect(plan.blocked).toEqual([]);
    expect(plan.ordered.map((one) => one.title)).toEqual(['无关', '写', '读']);
  });

  it('多级依赖按链排序', () => {
    const checks = [
      checkOf('读二', ['two'], undefined),
      checkOf('写二', ['one'], ['two']),
      checkOf('写一', undefined, ['one']),
    ];
    const plan = planChecks(checks);
    expect(plan.blocked).toEqual([]);
    expect(plan.ordered.map((one) => one.title)).toEqual(['写一', '写二', '读二']);
  });

  it('选的集合里没人提供前置时判为缺前置，不交给 run', () => {
    let ran = false;
    const checks = [checkOf('读', ['value'], undefined, { run: () => { ran = true; } })];
    const plan = planChecks(checks);
    expect(plan.ordered).toEqual([]);
    expect(plan.blocked).toHaveLength(1);
    expect(plan.blocked[0].missing).toEqual(['value']);
    expect(ran).toBe(false);
  });

  it('前置提供方自己缺前置时，下游也判缺前置', () => {
    const checks = [
      checkOf('下游', ['two'], undefined),
      checkOf('中间', ['one'], ['two']),
    ];
    const plan = planChecks(checks);
    expect(plan.ordered).toEqual([]);
    expect(plan.blocked.map((one) => [one.check.title, one.missing])).toEqual([
      ['下游', ['two']],
      ['中间', ['one']],
    ]);
  });

  it('自己提供又自己需要同一份现场不算缺前置', () => {
    const checks = [checkOf('自洽', ['value'], ['value'])];
    const plan = planChecks(checks);
    expect(plan.blocked).toEqual([]);
    expect(plan.ordered.map((one) => one.title)).toEqual(['自洽']);
  });

  it('缺少的多个前置全部列出', () => {
    const checks = [checkOf('读', ['a', 'b', 'c'], undefined)];
    const plan = planChecks(checks);
    expect(plan.blocked[0].missing).toEqual(['a', 'b', 'c']);
  });
});
