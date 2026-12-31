import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { dataCodeOfPage, pageFailureOf } from '../page-code.js';
import { readPageAnswer } from '../page-answer.js';
import { planResultsOf } from '../plan-results.js';
import {
  PAGE_CODE,
  PAGE_CODE_RULES,
  PAGE_FIELD,
  PAGE_LIMITS,
  PAGE_SUCCESS_KEYS,
  pageCodeRuleOf,
  pageFailureScript,
  pageRefusalScript,
  pageSuccessScript,
} from '../page-probe-protocol.js';
import { singlePageScriptOf, planPageScriptOf } from '../page-probe-script.js';

function evalShell(shell: string): Record<string, unknown> {
  return runInNewContext(`(${shell})`) as Record<string, unknown>;
}

describe('page-probe-protocol · 生成与解码同表往返', () => {
  it('每个页面码都在规则表里，且解码结果与表一致', () => {
    const codes = Object.values(PAGE_CODE);
    expect(new Set(codes).size).toBe(codes.length);
    expect(PAGE_CODE_RULES.map((rule) => rule.code).sort()).toEqual([...codes].sort());
    for (const rule of PAGE_CODE_RULES) {
      expect(pageCodeRuleOf(rule.code.toUpperCase())).toBe(rule);
      expect(dataCodeOfPage(rule.code)).toBe(rule.dataCode);
      expect(pageFailureOf(rule.code)).toMatchObject({ code: rule.dataCode, pageCode: rule.code });
    }
  });

  it('码的连字符 / 下划线 / 大小写写法都按同一张表归类', () => {
    for (const code of ['TOO-MANY-STEPS', 'too_many_steps', 'Too-Many-Steps']) {
      expect(dataCodeOfPage(code)).toBe('invalid-request');
    }
    for (const code of ['TOO-LARGE', 'too_large', 'SYSTEM_FORBIDDEN']) {
      expect(dataCodeOfPage(code)).toBe(code === 'SYSTEM_FORBIDDEN' ? 'permission-denied' : 'parse');
    }
  });

  it('脚本里的失败壳经解码器读回原码', () => {
    for (const code of Object.values(PAGE_CODE)) {
      const shell = evalShell(pageFailureScript(JSON.stringify(code), JSON.stringify('坏了')));
      const answer = readPageAnswer(shell);
      expect(answer).toEqual({ ok: false, pageCode: code, message: '坏了' });
      expect(readPageAnswer(evalShell(pageRefusalScript(JSON.stringify(code))))).toEqual({ ok: false, pageCode: code });
    }
  });

  it('成功壳的键与成功键词表同源，三个键都读得回', () => {
    expect([...PAGE_SUCCESS_KEYS]).toEqual([PAGE_FIELD.data, PAGE_FIELD.text, PAGE_FIELD.value]);
    for (const key of ['data', 'text', 'value'] as const) {
      const shell = evalShell(pageSuccessScript(key, '42'));
      expect(shell).toEqual({ ok: true, [key]: 42 });
      expect(readPageAnswer(shell)).toEqual({ ok: true, data: 42 });
    }
  });

  it('生成器的返回壳都带协议字段名', () => {
    const single = singlePageScriptOf({ origin: 'https://x.test', method: 'GET', path: '/a', auth: { kind: 'none' } });
    expect(single).toContain(pageFailureScript('got.code', 'got.message'));
    expect(single).toContain(pageSuccessScript('text', 'got.value'));
    expect(planPageScriptOf({ origin: 'https://x.test', steps: [] })).toContain(String(PAGE_LIMITS.maxSteps));
  });

  it('计划结果按同一套字段读出成功、失败与跳过', () => {
    const results = planResultsOf(
      {
        [PAGE_FIELD.ok]: true,
        [PAGE_FIELD.steps]: {
          a: { [PAGE_FIELD.ok]: true, [PAGE_FIELD.value]: 7, [PAGE_FIELD.elapsedMs]: 3 },
          b: { [PAGE_FIELD.ok]: false, [PAGE_FIELD.code]: PAGE_CODE.shape, [PAGE_FIELD.message]: '不对' },
        },
      },
      ['a', 'b', 'c'],
    );
    expect(results['a']).toEqual({ ok: true, data: 7, elapsedMs: 3 });
    expect(results['b']).toMatchObject({ ok: false, error: { code: 'parse', pageCode: PAGE_CODE.shape, message: '不对' } });
    expect(results['c']).toMatchObject({ ok: false, error: { code: 'skipped', pageCode: 'skipped' } });
  });
});
