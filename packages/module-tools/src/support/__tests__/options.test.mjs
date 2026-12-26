import { describe, expect, it } from 'vitest';
import { OptionError, parseOptions } from '../options.mjs';

describe('parseOptions', () => {
  it('值 flag 取后面的值；缺值或后面紧跟另一个 flag 都报缺值', () => {
    const options = parseOptions(['--author', '陈康', '--git'], {
      values: ['--author'],
      optional: ['--git'],
    });

    expect(options.value('--author')).toBe('陈康');
    expect(options.has('--git')).toBe(true);
    expect(options.value('--git')).toBeUndefined();
    expect(() => parseOptions(['--author'], { values: ['--author'] })).toThrow(OptionError);
    expect(() => parseOptions(['--author', '--git'], { values: ['--author'], optional: ['--git'] })).toThrow(
      /--author/,
    );
  });

  it('多值 flag 收集每个值；任一出现缺值都报错', () => {
    const options = parseOptions(['--label', '一', '--label', '二'], { repeatable: ['--label'] });

    expect(options.values('--label')).toEqual(['一', '二']);
    expect(options.values('--missing')).toEqual([]);
    expect(() => parseOptions(['--label', '一', '--label'], { repeatable: ['--label'] })).toThrow(/--label/);
  });

  it('位置参数跳过已被值 flag 消费的值；可选值只吃非 flag 的下一项', () => {
    const options = parseOptions(['demo', '--dir', 'out', 'tail'], { values: ['--dir'] });
    expect(options.positionals).toEqual(['demo', 'tail']);

    const withoutValue = parseOptions(['--git', '--yes', 'pos'], { optional: ['--git'] });
    expect(withoutValue.has('--git')).toBe(true);
    expect(withoutValue.value('--git')).toBeUndefined();
    expect(withoutValue.has('--yes')).toBe(true);
    expect(withoutValue.positionals).toEqual(['pos']);

    const withValue = parseOptions(['--git', 'upstream'], { optional: ['--git'] });
    expect(withValue.value('--git')).toBe('upstream');
    expect(withValue.positionals).toEqual([]);
  });

  it('非数组参数当作空参数；不用值的 flag 仍记作存在', () => {
    expect(parseOptions('nonsense').positionals).toEqual([]);
    expect(parseOptions(['--json']).has('--json')).toBe(true);
    expect(parseOptions(['--json']).value('--json')).toBeUndefined();
  });
});
