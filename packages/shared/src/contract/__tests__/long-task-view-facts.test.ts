import { describe, expect, it } from 'vitest';
import { longTaskProgressToneOf, longTaskStateKeyOf } from '../long-task/row.js';
import { answerValuesOf, missingRequiredFieldsOf } from '../long-task/presentation.js';

describe('长任务视图事实', () => {
  it('stopping 与 running 一样是 busy，stopped 是 neutral', () => {
    expect(longTaskProgressToneOf('running')).toBe('busy');
    expect(longTaskProgressToneOf('stopping')).toBe('busy');
    expect(longTaskProgressToneOf('stopped')).toBe('neutral');
    expect(longTaskProgressToneOf('ok')).toBe('ok');
    expect(longTaskProgressToneOf('failed')).toBe('bad');
    expect(longTaskProgressToneOf('needs-human')).toBe('warn');
  });

  it('状态词键六态各有一条', () => {
    expect(longTaskStateKeyOf('running')).toBe('longTask.state.running');
    expect(longTaskStateKeyOf('stopping')).toBe('longTask.state.stopping');
    expect(longTaskStateKeyOf('needs-human')).toBe('longTask.state.needsHuman');
    expect(longTaskStateKeyOf('stopped')).toBe('longTask.state.stopped');
    expect(longTaskStateKeyOf('ok')).toBe('longTask.state.ok');
    expect(longTaskStateKeyOf('failed')).toBe('longTask.state.failed');
  });
});

describe('长任务回执字段', () => {
  const fields = [
    { key: 'token', label: '令牌', required: true },
    { key: 'note', label: '备注' },
  ];

  it('缺的必填字段只看 trim 后的值', () => {
    expect(missingRequiredFieldsOf(fields, { token: '  ', note: 'x' }).map((one) => one.key)).toEqual(['token']);
    expect(missingRequiredFieldsOf(fields, { token: 'a', note: 'x' })).toEqual([]);
  });

  it('提交值有两种形状：行内只交碰过的键，详情补全所有字段', () => {
    expect(answerValuesOf(fields, { token: 'a' }, 'touched')).toEqual({ token: 'a' });
    expect(answerValuesOf(fields, { token: 'a' }, 'complete')).toEqual({ token: 'a', note: '' });
  });
});
