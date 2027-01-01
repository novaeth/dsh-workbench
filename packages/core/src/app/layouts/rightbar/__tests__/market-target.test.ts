import { describe, expect, it } from 'vitest';
import {
  originTargetOf,
  rowIdOfEntry,
  rowIdOfTarget,
  specOfTarget,
  targetIdOfId,
  targetKindOf,
} from '../../market/market-state/market-target';

describe('市场目标身份', () => {
  it('行 id 与动作目标 id 互相对应', () => {
    expect(targetIdOfId('mod')).toBe('unit:mod');
    expect(targetIdOfId('lib:foo')).toBe('shared:lib:foo');
    expect(targetIdOfId('extension:demo')).toBe('shared:extension:demo');
    expect(targetIdOfId('bin:x')).toBe('unit:bin:x');
    expect(targetIdOfId('unit:mod')).toBe('unit:mod');
    expect(targetIdOfId('plugin:@p/x')).toBe('plugin:@p/x');
    expect(targetIdOfId('shared:lib:foo')).toBe('unit:shared:lib:foo');
    expect(rowIdOfTarget('unit:mod')).toBe('mod');
    expect(rowIdOfTarget('shared:lib:foo')).toBe('lib:foo');
    expect(rowIdOfTarget('plugin:@p/x')).toBe('plugin:@p/x');
  });

  it('共享依赖动作按 origin 挂回发起的模块行', () => {
    expect(originTargetOf({ origin: 'argocd' })).toBe('unit:argocd');
    expect(rowIdOfEntry({ target: 'shared:lib:foo', origin: 'argocd' })).toBe('argocd');
    expect(rowIdOfEntry({ target: 'shared:lib:foo', origin: 'lib:foo' })).toBe('lib:foo');
    expect(rowIdOfEntry({ target: 'shared:lib:foo' })).toBe('lib:foo');
    expect(rowIdOfEntry({ target: 'unit:argocd' })).toBe('argocd');
  });

  it('★ 目标前缀只在这一处解码：种类与 spec / 包名都从这里取', () => {
    expect(targetKindOf('spec:@t/mod@1.0.0')).toBe('spec');
    expect(targetKindOf('plugin:@t/cli')).toBe('plugin');
    expect(targetKindOf('unit:mod')).toBe('unit');
    expect(targetKindOf('shared:lib:foo')).toBe('shared');
    expect(targetKindOf('workbench:self')).toBe('workbench');
    expect(targetKindOf('mod')).toBe('unit');

    expect(specOfTarget('spec:@t/mod@1.0.0')).toBe('@t/mod@1.0.0');
    expect(specOfTarget('spec:  @t/mod  ')).toBe('@t/mod');
    expect(specOfTarget('spec:')).toBeUndefined();
    expect(specOfTarget('unit:mod')).toBeUndefined();
  });
});
