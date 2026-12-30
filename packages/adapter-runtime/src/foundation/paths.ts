import { join } from 'node:path';
import { runtimeLayoutAtOf, runtimeLayoutOf } from '@dsh-workbench/shared/host-internal/runtime';
import { OPENCLI_NPM_PACKAGE } from './opencli-identity.js';
import { opencliRuntimePathsOf } from './opencli-command-face.js';

export const OPENCLI_RUNTIME_ID = 'opencli';
export { OPENCLI_MANIFEST_FILE } from './opencli-command-face.js';
export { OPENCLI_NPM_PACKAGE };

const layout = (): ReturnType<typeof runtimeLayoutOf> => runtimeLayoutOf(OPENCLI_RUNTIME_ID);

export function isolatedRoot(): string {
  return opencliRuntimePathsOf().root;
}

export function isolatedHome(): string {
  return opencliRuntimePathsOf().home;
}

export function userAdapterSitesDir(): string {
  return opencliRuntimePathsOf().sitesDir;
}

export function userAdapterSiteDir(site: string): string {
  return join(userAdapterSitesDir(), site);
}

export function gitPluginsDir(): string {
  return join(isolatedRoot(), 'plugins-git');
}

export function gitPluginDir(site: string): string {
  return join(gitPluginsDir(), site);
}

export function sessionStateDir(): string {
  return join(layout().root, 'state', 'sessions');
}

export function vendorPrefix(): string {
  return layout().vendorPrefix;
}

export function vendorPluginsDir(): string {
  return layout().vendorPluginsDir;
}

export function vendorPeerLink(): { readonly dir: string; readonly parent: string } {
  const base = join(vendorPrefix(), 'node_modules');
  const [scope] = OPENCLI_NPM_PACKAGE.split('/');
  return { dir: join(base, ...OPENCLI_NPM_PACKAGE.split('/')), parent: join(base, scope ?? '') };
}

export function libsPrefix(): string {
  return layout().libsPrefix;
}

export function libsBinDir(): string {
  return layout().libsBinDir;
}

export function libsBinDirOf(workbenchRoot: string): string {
  return runtimeLayoutAtOf(join(workbenchRoot, OPENCLI_RUNTIME_ID)).libsBinDir;
}

export function toolchainOpencliDir(): string {
  return opencliRuntimePathsOf().toolchainDir;
}

export function npmCacheDir(): string {
  return layout().npmCacheDir;
}

export function pnpmStoreDir(): string {
  return layout().pnpmStoreDir;
}
