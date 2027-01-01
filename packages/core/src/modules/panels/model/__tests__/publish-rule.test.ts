import { describe, expect, it } from 'vitest';
import { SOURCE_MARKET_ONLY_TEXT, sourceDeniedOf } from '../publish/publish-rule';

describe('sourceDeniedOf：source 只用于模块市场', () => {
  it('非市场出口带 source 拒绝；空出口、market、local、verify、refresh 放行', () => {
    const rule = (target: string, extra: Partial<{ verify: boolean; refresh: boolean; source: string }> = {}) =>
      sourceDeniedOf({ target, source: extra.source ?? 'team', refresh: extra.refresh ?? false, verify: extra.verify ?? false });

    expect(rule('team')).toBe(SOURCE_MARKET_ONLY_TEXT);
    expect(rule('tarball')).toBe(SOURCE_MARKET_ONLY_TEXT);
    expect(rule('')).toBeUndefined();
    expect(rule('market')).toBeUndefined();
    expect(rule('local')).toBeUndefined();
    expect(rule('team', { verify: true })).toBeUndefined();
    expect(rule('team', { refresh: true })).toBeUndefined();
    expect(sourceDeniedOf({ target: 'team', source: '', refresh: false, verify: false })).toBeUndefined();
  });
});
