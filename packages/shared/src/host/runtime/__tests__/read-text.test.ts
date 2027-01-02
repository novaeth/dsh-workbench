import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readTextOrEmpty, readTextOrNull } from '../fs/read-text.js';

let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-read-text-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('readText 读取助手', () => {
  it('读得到时返回原文，不存在时按调用方口径返回 null 或空串', () => {
    const file = join(root, 'a.txt');
    writeFileSync(file, '内容');
    expect(readTextOrNull(file)).toBe('内容');
    expect(readTextOrEmpty(file)).toBe('内容');
    const missing = join(root, 'missing.txt');
    expect(readTextOrNull(missing)).toBeNull();
    expect(readTextOrEmpty(missing)).toBe('');
  });
});
