import { describe, expect, it } from 'vitest';
import { sourceCapabilitiesOf } from '../market-source-capabilities.js';

describe('sourceCapabilitiesOf', () => {
  it('git + artifacts-in-repo 可写可发布，只允许改回只读', () => {
    expect(sourceCapabilitiesOf({ kind: 'git', policy: 'artifacts-in-repo' })).toEqual({
      kind: 'git',
      policy: 'artifacts-in-repo',
      writable: null,
      publishable: true,
      display: 'writable',
      approval: 'writable',
      policyActions: ['disable'],
    });
  });

  it('git + catalog-only / 未写 policy 可申请可发布，只允许开启', () => {
    for (const policy of ['catalog-only', undefined] as const) {
      const caps = sourceCapabilitiesOf({ kind: 'git', ...(policy === undefined ? {} : { policy }) });
      expect(caps.publishable).toBe(false);
      expect(caps.display).toBe('read-only');
      expect(caps.policyActions).toEqual(['enable']);
      expect(caps.writable).toBeNull();
    }
  });

  it('http 只读、无 policy 动作；审批行仍只看 policy（与原逻辑一致）', () => {
    expect(sourceCapabilitiesOf({ kind: 'http', policy: 'catalog-only' })).toEqual({
      kind: 'http',
      policy: 'catalog-only',
      writable: false,
      publishable: false,
      display: 'read-only',
      approval: 'read-only',
      policyActions: [],
    });
    expect(sourceCapabilitiesOf({ kind: 'http', policy: 'artifacts-in-repo' }).approval).toBe('writable');
  });
});
