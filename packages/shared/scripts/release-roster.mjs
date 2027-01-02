import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkFiles } from '../src/host/runtime/fs/walk.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(HERE, '..', '..', '..');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function scopeOf(name) {
  const cut = typeof name === 'string' ? name.indexOf('/') : -1;
  return cut > 0 && name.startsWith('@') ? name.slice(0, cut + 1) : '';
}

export function publishablePackages(root = REPO_ROOT) {
  const scope = scopeOf(readJson(join(root, 'package.json')).name);
  const toolchain = `${scope}module-tools`;
  const packages = [];
  for (const jsonPath of walkFiles(join(root, 'packages'), { skipHidden: true })) {
    if (basename(jsonPath) !== 'package.json') continue;
    const manifest = readJson(jsonPath);
    if (
      typeof manifest.name !== 'string' ||
      !manifest.name.startsWith(scope) ||
      manifest.private === true ||
      manifest.publishConfig === undefined
    ) {
      continue;
    }
    packages.push({
      name: manifest.name,
      version: manifest.version,
      dir: dirname(jsonPath),
      jsonPath,
      manifest,
      registry: manifest.publishConfig.registry ?? 'https://registry.npmjs.org/',
      selfUpdate: manifest.dsh?.workbench === undefined && manifest.name !== toolchain,
    });
  }
  return packages.sort((left, right) => left.name.localeCompare(right.name));
}

export function releasePackagesContent(root = REPO_ROOT) {
  const packages = publishablePackages(root);
  const names = packages.map((pkg) => pkg.name);
  const selfUpdate = packages.filter((pkg) => pkg.selfUpdate).map((pkg) => pkg.name);
  const renderList = (list) => `[\n${list.map((name) => `  '${name}',`).join('\n')}\n] as const;`;
  return `export const RELEASE_PACKAGES = ${renderList(names)}\n\nexport const SELF_UPDATE_PACKAGES = ${renderList(selfUpdate)}\n`;
}
