import { describe, expect, it } from 'vitest';
import { OptionError } from '../options.mjs';
import { createCheckContext, flagOf, isOnly } from '../check-context.mjs';

describe('createCheckContext', () => {
  it('只把 only / flags / options 收成一份调用上下文，范围由 runner 单独传', () => {
    const context = createCheckContext({ only: 'kit', args: ['--file', 'Card'] });

    expect(context.only).toBe('kit');
    expect(context.flags).toEqual(['--file', 'Card']);
    expect(context.options.value('--file')).toBe('Card');
    expect('scope' in context).toBe(false);
  });

  it('缺省的 only 是 undefined、flags 是空数组，空串 only 当没指定', () => {
    expect(createCheckContext({})).toMatchObject({ only: undefined, flags: [] });
    expect(createCheckContext({ only: '' }).only).toBeUndefined();
    expect(createCheckContext({ args: 'nonsense' }).flags).toEqual([]);
  });
});

describe('flagOf', () => {
  it('取 flag 后面跟着的值；没有值或没给 flag 都是 undefined', () => {
    const context = createCheckContext({ args: ['--file', 'Card', '--files'] });

    expect(flagOf(context, '--file')).toBe('Card');
    expect(flagOf(context, '--files')).toBeUndefined();
    expect(flagOf(context, '--missing')).toBeUndefined();
    expect(flagOf(undefined, '--file')).toBeUndefined();
  });

  it('--file 后紧跟另一个 flag 时报缺值，不静默当成没给', () => {
    expect(() => createCheckContext({ args: ['--file', '--files'] })).toThrow(OptionError);
  });
});

describe('isOnly', () => {
  it('只有 only 正好是这个名字才算单独跑它', () => {
    expect(isOnly(createCheckContext({ only: 'kit' }), 'kit')).toBe(true);
    expect(isOnly(createCheckContext({ only: 'kit' }), 'lint')).toBe(false);
    expect(isOnly(createCheckContext({}), 'kit')).toBe(false);
    expect(isOnly(undefined, 'kit')).toBe(false);
  });
});
