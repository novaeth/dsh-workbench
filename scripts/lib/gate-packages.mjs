import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/[/\\]+$/, '');

const GATE_EXCLUDED = {
  docs: '文档站源码，不出货，也不进运行时门禁',
  'adapter-profile': '已弃用的兼容占位包，只有包名再导出',
};

export function workspacePackages() {
  return readdirSync(join(ROOT, 'packages'))
    .map((name) => {
      const dir = `packages/${name}`;
      const file = join(ROOT, dir, 'package.json');
      if (!existsSync(file)) return undefined;
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      return { dir, manifest };
    })
    .filter((one) => one !== undefined && typeof one.manifest.name === 'string')
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

export function packagesOnDisk() {
  return workspacePackages().map((one) => ({
    name: one.dir.slice('packages/'.length),
    manifest: one.manifest,
  }));
}

export function gateScannedPackages() {
  return packagesOnDisk()
    .map((one) => one.name)
    .filter((name) => !(name in GATE_EXCLUDED));
}

export function adapterGatePackages() {
  return gateScannedPackages().filter((name) => name.startsWith('adapter-') || name.startsWith('adapters-'));
}
