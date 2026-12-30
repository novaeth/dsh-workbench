import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { pathKeyOf, pathWithBinsOf } from '@dsh-workbench/shared/host-internal/platform';
import { linkDir, removePath } from '@dsh-workbench/shared/host-internal/runtime';
import {
  libsBinDir,
  libsPrefix,
  toolchainOpencliDir,
  vendorPluginsDir,
} from '../foundation/paths.js';
import { OPENCLI_NPM_PACKAGE } from '../foundation/opencli-identity.js';


export function ensureLibsBinOnPath(env: NodeJS.ProcessEnv = process.env): boolean {
  const dir = libsBinDir();
  const key = pathKeyOf(env);
  const current = env[key] ?? '';
  if (current.split(delimiter).includes(dir)) return false;
  env[key] = pathWithBinsOf(current, [dir]);
  return true;
}

function pointsAt(link: string, target: string): boolean {
  try {
    return realpathSync(link) === realpathSync(target);
  } catch {
    return false;
  }
}

export function ensureLibsPrefix(): boolean {
  const dir = libsPrefix();
  if (existsSync(dir)) return false;
  mkdirSync(dir, { recursive: true });
  return true;
}

export function libsOpencliPeerLink(): string {
  return join(libsPrefix(), 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'));
}

export function detachLibsOpencliPeer(): boolean {
  const link = libsOpencliPeerLink();
  if (!existsSync(link)) return false;
  try {
    removePath(link);
    return true;
  } catch {
    return false;
  }
}

function linkRuntimePeer(link: string): boolean {
  const target = toolchainOpencliDir();
  if (!existsSync(target)) return false;
  if (pointsAt(link, target)) return false;
  try {
    mkdirSync(dirname(link), { recursive: true });
    linkDir(target, link);
    return true;
  } catch {
    return false;
  }
}

export function ensureLibsOpencliPeer(): boolean {
  return linkRuntimePeer(libsOpencliPeerLink());
}

export function ensureVendorOpencliPeer(): boolean {
  return linkRuntimePeer(join(vendorPluginsDir(), ...OPENCLI_NPM_PACKAGE.split('/')));
}
