import { describe, expect, it } from 'vitest';
import {
  BUNDLE_INSPECT_PROBLEMS,
  isEffectiveApplication,
  isFailedApplication,
  isShippedApplication,
} from '../protocol/bundle-install';

describe('bundle application 类别', () => {
  it('applied / restart-required 已写入且已生效', () => {
    for (const value of ['applied', 'restart-required']) {
      expect(isShippedApplication(value)).toBe(true);
      expect(isEffectiveApplication(value)).toBe(true);
      expect(isFailedApplication(value)).toBe(false);
    }
  });

  it('overridden 只在已写入里：不算生效，也不算失败', () => {
    expect(isShippedApplication('overridden')).toBe(true);
    expect(isEffectiveApplication('overridden')).toBe(false);
    expect(isFailedApplication('overridden')).toBe(false);
  });

  it('failed / cancelled 是终态失败', () => {
    for (const value of ['failed', 'cancelled']) {
      expect(isShippedApplication(value)).toBe(false);
      expect(isEffectiveApplication(value)).toBe(false);
      expect(isFailedApplication(value)).toBe(true);
    }
  });

  it('undefined 不属于任何类别', () => {
    expect(isShippedApplication(undefined)).toBe(false);
    expect(isEffectiveApplication(undefined)).toBe(false);
    expect(isFailedApplication(undefined)).toBe(false);
  });

  it('协议词表包含两种拒绝原因：not-a-module-or-plugin / module-builtin-missing', () => {
    expect(BUNDLE_INSPECT_PROBLEMS).toContain('not-a-module-or-plugin');
    expect(BUNDLE_INSPECT_PROBLEMS).toContain('module-builtin-missing');
  });
});
