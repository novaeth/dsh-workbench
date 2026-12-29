import { describe, expect, it } from 'vitest';
import { timeoutProblemOf } from '../../../contract/data-limits.js';
import { sitesProblemsOf } from '../../../contract/unit/unit-site.js';
import { planProblemOf } from '../data-plan-check.js';
import { recipeProblemOf } from '../recipe-rules.js';

describe('数据读取 timeoutMs 边界', () => {
  it('1000..120000 之外都判问题，默认值同源', () => {
    expect(timeoutProblemOf(undefined)).toBeUndefined();
    expect(timeoutProblemOf(1_000)).toBeUndefined();
    expect(timeoutProblemOf(120_000)).toBeUndefined();
    for (const bad of [0, 999, 120_001, 1.5, '500']) {
      expect(timeoutProblemOf(bad)).toBe('timeoutMs 要在 1000..120000');
    }
  });

  it('配方、计划与站点声明同一个结论', () => {
    expect(recipeProblemOf({ origin: 'https://x.example.com', request: { method: 'GET', path: '/api' }, timeoutMs: 500 })).toBe(
      'timeoutMs 要在 1000..120000',
    );
    expect(
      planProblemOf({ steps: [], timeoutMs: 500 } as never).some((one) => one.path === 'timeoutMs'),
    ).toBe(true);
    expect(
      sitesProblemsOf('sites', { oa: { origin: 'https://x.example.com', timeoutMs: 500 } }).join(' '),
    ).toContain('timeoutMs 要在 1000..120000');
  });
});
