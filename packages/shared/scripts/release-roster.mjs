import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(HERE, '..', '..', '..');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function walk(dir, found = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, found);
    else if (entry === 'package.json') found.push(full);
  }
  return found;
}

export function scopeOf(name) {
  const cut = typeof name === 'string' ? name.indexOf('/') : -1;
  return cut > 0 && name.startsWith('@') ? name.slice(0, cut + 1) : '';
}

export function publishablePackages(root = REPO_ROOT) {
  const scope = scopeOf(readJson(join(root, 'package.json')).name);
  const toolchain = `${scope}module-tools`;
  return walk(join(root, 'packages'))
    .map((jsonPath) => ({ jsonPath, manifest: readJson(jsonPath) }))
    .filter(
      ({ manifest }) =>
        typeof manifest.name === 'string' &&
        manifest.name.startsWith(scope) &&
        manifest.private !== true &&
        manifest.publishConfig !== undefined,
    )
    .map(({ jsonPath, manifest }) => ({
      name: manifest.name,
      version: manifest.version,
      dir: dirname(jsonPath),
      jsonPath,
      manifest,
      registry: manifest.publishConfig.registry ?? 'https://registry.npmjs.org/',
      selfUpdate: manifest.dsh?.workbench === undefined && manifest.name !== toolchain,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function readReleaseNames(root = REPO_ROOT) {
  return publishablePackages(root).map((pkg) => pkg.name);
}

export function readSelfUpdateNames(root = REPO_ROOT) {
  return publishablePackages(root)
    .filter((pkg) => pkg.selfUpdate)
    .map((pkg) => pkg.name);
}

export function releasePackagesContent(root = REPO_ROOT) {
  const packages = publishablePackages(root);
  const names = packages.map((pkg) => pkg.name);
  const selfUpdate = packages.filter((pkg) => pkg.selfUpdate).map((pkg) => pkg.name);
  const renderList = (list) => `[\n${list.map((name) => `  '${name}',`).join('\n')}\n] as const;`;
  return `export const RELEASE_PACKAGES = ${renderList(names)}\n\nexport const SELF_UPDATE_PACKAGES = ${renderList(selfUpdate)}\n`;
}
