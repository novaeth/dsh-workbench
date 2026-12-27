import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('kernel/contract 只有一份协议入口', () => {
  it('没有逐协议的转发子文件', () => {
    const entries = readdirSync(new URL('..', import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => entry.name)
      .sort();
    expect(entries).toEqual(['index.ts']);
  });
});
