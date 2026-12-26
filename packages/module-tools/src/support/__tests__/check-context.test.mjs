import { describe, expect, it } from 'vitest';
import { createCheckContext, flagOf, isOnly } from '../check-context.mjs';

describe('createCheckContext', () => {
  it('把 only / args / flags / scope 收成一份调用上下文', () => {
    const scope = new Set(['@demo/module-x']);
    const context = createCheckContext({ only: 'kit', args: ['--file', 'Card'], scope });

    expect(context.only).toBe('kit');
    expect(context.args).toEqual(['--file', 'Card']);
    expect(context.flags).toEqual(['--file', 'Card']);
    expect(context.scope).toBe(scope);
  });

  it('缺省的 only 是 undefined、args 与 flags 是空数组，空串 only 当没指定', () => {
    expect(createCheckContext({})).toEqual({ only: undefined, args: [], flags: [], scope: undefined });
    expect(createCheckContext({ only: '' }).only).toBeUndefined();
    expect(createCheckContext({ args: 'nonsense' }).flags).toEqual([]);
  });
});

describe('flagOf', () => {
  it('取 flag 后面跟着的值；没有值、被另一个 flag 截断或没给 flag 都是 undefined', () => {
    const context = createCheckContext({ args: ['--file', 'Card', '--files'] });

    expect(flagOf(context, '--file')).toBe('Card');
    expect(flagOf(context, '--files')).toBeUndefined();
    expect(flagOf(context, '--missing')).toBeUndefined();
    expect(flagOf(createCheckContext({ args: ['--file', '--files'] }), '--file')).toBeUndefined();
    expect(flagOf(undefined, '--file')).toBeUndefined();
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
