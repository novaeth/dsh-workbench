import { describe, expect, it } from 'vitest';
import { messagesProblemsOf } from '../validate.js';

describe('messagesProblemsOf', () => {
  it('合规贡献没有问题', () => {
    expect(
      messagesProblemsOf('issues', {
        zh: { 'issues.title': '我的缺陷', 'issues.empty': '没有缺陷' },
        en: { 'issues.title': 'My defects', 'issues.empty': 'No defects' },
      }),
    ).toEqual([]);
  });

  it('zh 与 en 的键必须一一对应', () => {
    const problems = messagesProblemsOf('issues', {
      zh: { 'issues.a': '甲', 'issues.b': '乙' },
      en: { 'issues.a': 'A' },
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('两语言不同构');
    expect(problems[0]).toContain('zh 2 键');
    expect(problems[0]).toContain('en 1 键');
  });

  it('每个值都得是非空字符串：空白与类型不对都点名到语言和键', () => {
    const problems = messagesProblemsOf('issues', {
      zh: { 'issues.empty': '   ', 'issues.num': 5 },
      en: { 'issues.empty': '', 'issues.num': 'N' },
    });

    expect(problems).toEqual([
      'zh.issues.empty 是空的',
      'zh.issues.num 不是字符串',
      'en.issues.empty 是空的',
    ]);
  });

  it('键必须以 <unit>. 开头：每个坏键只报一次', () => {
    const problems = messagesProblemsOf('issues', {
      zh: { 'issues.ok': '好', 'other.key': '错' },
      en: { 'issues.ok': 'Ok', 'other.key': 'Wrong' },
    });

    expect(problems).toEqual(['键必须以 "issues." 开头：other.key']);
  });

  it('一次给出全部问题：键不同构、坏前缀、空值同时报出来', () => {
    const problems = messagesProblemsOf('issues', {
      zh: { 'issues.ok': '好', 'wrong.key': '错', 'issues.blank': '   ' },
      en: { 'issues.ok': 'Ok', 'wrong.key': 'Wrong' },
    });

    expect(problems).toEqual([
      '两语言不同构：zh 3 键 / en 2 键',
      '键必须以 "issues." 开头：wrong.key',
      'zh.issues.blank 是空的',
    ]);
  });

});
