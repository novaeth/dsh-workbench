import { describe, expect, it } from 'vitest';
import { originTargetOf, rowIdOfEntry, rowIdOfTarget, targetIdOfId } from '../market-state/market-target';

describe('市场目标身份', () => {
  it('行 id 与动作目标 id 互相对应', () => {
    expect(targetIdOfId('mod')).toBe('unit:mod');
    expect(targetIdOfId('lib:foo')).toBe('shared:lib:foo');
    expect(targetIdOfId('extension:demo')).toBe('shared:extension:demo');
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
});
