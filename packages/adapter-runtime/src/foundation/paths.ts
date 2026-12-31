import { join } from 'node:path';
import { OPENCLI_NPM_PACKAGE } from './opencli-identity.js';
import { opencliRuntimePathsOf } from './opencli-command-face.js';

export const OPENCLI_RUNTIME_ID = 'opencli';
export { OPENCLI_MANIFEST_FILE } from './opencli-command-face.js';
export { OPENCLI_NPM_PACKAGE };

const runtime = () => opencliRuntimePathsOf();

export const isolatedRoot = (): string => runtime().root;
export const isolatedHome = (): string => runtime().home;
export const userAdapterSitesDir = (): string => runtime().sitesDir;
export function userAdapterSiteDir(site: string): string { return runtime().siteDirOf(site); }
export function gitPluginsDir(): string { return runtime().gitPluginsDir; }
export function gitPluginDir(site: string): string { return runtime().gitPluginDirOf(site); }
export const sessionStateDir = (): string => runtime().sessionStateDir;
export const vendorPrefix = (): string => runtime().vendorPrefix;
export const vendorPluginsDir = (): string => runtime().vendorPluginsDir;
export function vendorPeerLink(): { readonly dir: string; readonly parent: string } {
  const base = runtime().vendorPluginsDir;
  const [scope] = OPENCLI_NPM_PACKAGE.split('/');
  return { dir: join(base, ...OPENCLI_NPM_PACKAGE.split('/')), parent: join(base, scope ?? '') };
}
export const libsPrefix = (): string => runtime().libsPrefix;
export const libsBinDir = (): string => runtime().libsBinDir;
export function libsBinDirOf(workbenchRoot: string): string {
  return opencliRuntimePathsOf({ root: join(workbenchRoot, OPENCLI_RUNTIME_ID) }).libsBinDir;
}
export const toolchainOpencliDir = (): string => runtime().toolchainPackageDir;
export const npmCacheDir = (): string => runtime().npmCacheDir;
export const pnpmStoreDir = (): string => runtime().pnpmStoreDir;
