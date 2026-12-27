import { describe, expect, it } from 'vitest';

describe('adapter-profile 兼容空壳', () => {
  it('不提供任何运行时导出', async () => {
    const loaded = await import('../index.js');
    expect(Object.keys(loaded)).toEqual([]);
  });
});
