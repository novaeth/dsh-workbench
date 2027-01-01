import { describe, expect, it } from 'vitest';
import { installedBlockedText } from '../model/market-transaction/market-install-error';

describe('给 agent 的那行 core peer 要求', () => {
  it('★ 有要求就写清要求与当前；没有就什么都不加', () => {
    expect(
      installedBlockedText({
        kind: 'needs-workbench',
        requirements: { '@dsh-workbench/core': '^1.9.0' },
        runtimeVersion: '1.5.6',
      }),
    ).toBe(' · 要求工作台 ^1.9.0，当前 1.5.6');
    expect(installedBlockedText(undefined)).toBe('');
    expect(installedBlockedText({ kind: 'needs-workbench' })).toBe('');
  });
});
