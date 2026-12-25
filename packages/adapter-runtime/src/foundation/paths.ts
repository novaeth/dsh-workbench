import { join } from 'node:path';
import { OPENCLI_NPM_PACKAGE, runtimeLayoutOf } from '@dsh-workbench/shared/host';

export const OPENCLI_RUNTIME_ID = 'opencli';
export const OPENCLI_MANIFEST_FILE = 'opencli-plugin.json';
export const OPENCLI_RUNTIME_FIELD = 'opencli';
export { OPENCLI_NPM_PACKAGE };

const layout = (): ReturnType<typeof runtimeLayoutOf> => runtimeLayoutOf(OPENCLI_RUNTIME_ID);

export function isolatedRoot(): string {
  return layout().root;
}

export function isolatedHome(): string {
  return layout().home;
}

export function userAdapterSitesDir(): string {
  return join(isolatedHome(), '.opencli', 'clis');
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

export function toolchainOpencliDir(): string {
  return join(isolatedRoot(), 'toolchain', 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'));
}

export function npmCacheDir(): string {
  return layout().npmCacheDir;
}

export function pnpmStoreDir(): string {
  return layout().pnpmStoreDir;
}
