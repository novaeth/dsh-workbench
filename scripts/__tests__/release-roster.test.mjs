import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  publishablePackages,
  releasePackagesContent,
} from '../../packages/shared/scripts/release-roster.mjs';

const roots = [];

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'wb-release-roster-'));
  roots.push(root);
  writeJson(join(root, 'package.json'), { name: '@demo/root', private: true });
  const pkg = (path, manifest) => writeJson(join(root, 'packages', path, 'package.json'), manifest);
  pkg('core', { name: '@demo/core', version: '1.0.0', publishConfig: {} });
  pkg('shared', { name: '@demo/shared', version: '1.0.0', publishConfig: {} });
  pkg('module-tools', { name: '@demo/module-tools', version: '1.0.0', publishConfig: {} });
  pkg('module-hello', { name: '@demo/module-hello', version: '1.0.0', publishConfig: {}, dsh: { workbench: { module: true } } });
  pkg('nested/deep', { name: '@demo/deep', version: '1.0.0', publishConfig: {} });
  pkg('private-one', { name: '@demo/private-one', version: '1.0.0', private: true, publishConfig: {} });
  pkg('no-publish-config', { name: '@demo/no-publish-config', version: '1.0.0' });
  pkg('other-scope', { name: '@other/pkg', version: '1.0.0', publishConfig: {} });
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('发布包名册：一条判定回答哪些包随发', () => {
  it('递归扫 packages、认 root scope、排除 private / 无 publishConfig / 别的 scope；自更新排除 module-tools 与 dsh.workbench', () => {
    const root = fixture();
    const packages = publishablePackages(root);
    expect(packages.map((pkg) => pkg.name)).toEqual([
      '@demo/core',
      '@demo/deep',
      '@demo/module-hello',
      '@demo/module-tools',
      '@demo/shared',
    ]);
    expect(packages.map((pkg) => pkg.name)).toEqual([
      '@demo/core',
      '@demo/deep',
      '@demo/module-hello',
      '@demo/module-tools',
      '@demo/shared',
    ]);
    expect(packages.filter((pkg) => pkg.selfUpdate).map((pkg) => pkg.name)).toEqual([
      '@demo/core',
      '@demo/deep',
      '@demo/shared',
    ]);
  });

  it('生成内容带两份名册，与名册顺序一致', () => {
    const root = fixture();
    const content = releasePackagesContent(root);
    expect(content).toContain("export const RELEASE_PACKAGES = [\n  '@demo/core',\n  '@demo/deep',");
    expect(content).toContain("export const SELF_UPDATE_PACKAGES = [\n  '@demo/core',\n  '@demo/deep',\n  '@demo/shared',\n] as const;");
  });
});
