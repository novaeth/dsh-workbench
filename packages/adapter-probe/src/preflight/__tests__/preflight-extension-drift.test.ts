import { describe, expect, it } from 'vitest';
import { extensionDriftOf } from '../preflight-bridge.js';

describe('extensionDriftOf', () => {
  it('少一边版本就不判', () => {
    expect(extensionDriftOf(undefined, '1.0.27')).toBeUndefined();
    expect(extensionDriftOf('1.0.27', undefined)).toBeUndefined();
  });

  it('同版本不提示', () => {
    expect(extensionDriftOf('1.0.27', '1.0.27')).toBeUndefined();
  });

  it('★ 浏览器里装的比随包新 → 不是漂移，别念', () => {
    expect(extensionDriftOf('1.0.28', '1.0.27')).toBeUndefined();
    expect(extensionDriftOf('1.1.0', '1.0.27')).toBeUndefined();
  });

  it('浏览器里装的比随包旧 → 提示该更新了', () => {
    expect(extensionDriftOf('1.0.22', '1.0.27')).toBe('浏览器扩展是 v1.0.22，工作台需要 v1.0.27');
  });
});
