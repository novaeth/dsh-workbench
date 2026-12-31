import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PackageManifestError, readPackageManifest } from '../pack-files.mjs';

describe('readPackageManifest', () => {
  it('读回合法 package.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-manifest-'));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@demo/probe', version: '0.1.0' }));
    expect(readPackageManifest(root)).toEqual({ name: '@demo/probe', version: '0.1.0' });
  });

  it('没有 package.json 时给出包目录口径', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-manifest-'));
    expect(() => readPackageManifest(root)).toThrow(PackageManifestError);
    expect(() => readPackageManifest(root)).toThrow(`${root} 中没有 package.json —— 该目录不是包目录`);
  });

  it('非法 JSON 与非对象都拒绝', () => {
    const bad = mkdtempSync(join(tmpdir(), 'wb-manifest-'));
    writeFileSync(join(bad, 'package.json'), '{');
    expect(() => readPackageManifest(bad)).toThrow('package.json 不是合法 JSON');
    const array = mkdtempSync(join(tmpdir(), 'wb-manifest-'));
    writeFileSync(join(array, 'package.json'), '[]');
    expect(() => readPackageManifest(array)).toThrow('package.json 不是对象');
    const nil = mkdtempSync(join(tmpdir(), 'wb-manifest-'));
    writeFileSync(join(nil, 'package.json'), 'null');
    expect(() => readPackageManifest(nil)).toThrow('package.json 不是对象');
  });
});
