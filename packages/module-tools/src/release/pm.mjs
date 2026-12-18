import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { manifestOf } from '../support/discover.mjs';

const KNOWN = ['pnpm', 'yarn', 'bun', 'npm'];

const LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['pnpm-workspace.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
];

function declaredOf(root) {
  const manifest = manifestOf(root);
  if (manifest === undefined || manifest === null || typeof manifest !== 'object') return '';
  const value = typeof manifest.packageManager === 'string' ? manifest.packageManager.trim() : '';
  const name = value.split('@')[0].trim().toLowerCase();
  return KNOWN.includes(name) ? name : '';
}

export function packageManagerOf(root) {
  const declared = declaredOf(root);
  if (declared !== '') return declared;
  let dir = root;
  for (;;) {
    for (const [file, name] of LOCKFILES) {
      if (existsSync(join(dir, file))) return name;
    }
    if (existsSync(join(dir, '.git'))) return 'npm';
    const parent = dirname(dir);
    if (parent === dir) return 'npm';
    dir = parent;
  }
}
