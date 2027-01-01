import { describe, expect, it } from 'vitest';
import { updateVerdictOf } from '../../market/market-rows/market-update-verdict';

describe('更新回执怎么读', () => {
  it('★ update-bundle 回退到模块路径（回执只有 unit、没有 kind）不算模块消失', () => {
    const verdict = updateVerdictOf({
      action: 'update-bundle',
      change: undefined,
      module: { version: '1.1.0' },
    });

    expect(verdict.kind).toBe('ok');
  });

  it('真的不是模块时才判 gone', () => {
    const verdict = updateVerdictOf({
      action: 'update-bundle',
      change: undefined,
      module: { kind: 'not-module', pkg: 'plain-pkg' },
    });

    expect(verdict.kind).toBe('gone');
  });
});
