import { describe, expect, it } from 'vitest';
import { readExtensionOf } from '../extension-source.js';

describe('readExtensionOf', () => {
  it('读出扩展目录', () => {
    const found = { dir: '/tmp/ext', version: '1.2.3', source: 'bundled' as const };
    expect(readExtensionOf(() => found)).toBe(found);
  });

  it('读失败时记一句并退回没有', () => {
    const lines: string[] = [];
    const value = readExtensionOf(
      () => {
        throw new Error('boom');
      },
      (line) => lines.push(line),
    );
    expect(value).toBeUndefined();
    expect(lines).toEqual(['读取浏览器扩展目录失败：Error: boom']);
  });

  it('没有记日志的地方也能吞掉读失败', () => {
    expect(
      readExtensionOf(() => {
        throw new Error('boom');
      }),
    ).toBeUndefined();
  });
});
