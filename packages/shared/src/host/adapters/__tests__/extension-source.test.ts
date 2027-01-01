import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENSION_MANIFEST_FILE, extensionManifestVersionOf, readExtensionOf } from '../extension-source.js';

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

describe('extensionManifestVersionOf', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-manifest-'));

  it('读出 manifest 的 version 并去掉空白', () => {
    writeFileSync(join(dir, EXTENSION_MANIFEST_FILE), JSON.stringify({ version: ' 1.2.3 ' }));
    expect(extensionManifestVersionOf(dir)).toBe('1.2.3');
  });

  it('目录缺失、文件缺失或版本为空都退回 undefined', () => {
    expect(extensionManifestVersionOf(undefined)).toBeUndefined();
    expect(extensionManifestVersionOf(join(dir, 'missing'))).toBeUndefined();
    writeFileSync(join(dir, EXTENSION_MANIFEST_FILE), JSON.stringify({ version: '  ' }));
    expect(extensionManifestVersionOf(dir)).toBeUndefined();
  });

  it('用完清理临时目录', () => {
    rmSync(dir, { recursive: true, force: true });
    expect(extensionManifestVersionOf(dir)).toBeUndefined();
  });
});
