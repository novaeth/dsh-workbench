import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_NPM_REGISTRY,
  OPENCLI_CATALOG_ENV,
  OPENCLI_PIN_ENV,
  OPENCLI_REGISTRY_ENV,
  quoteShellArg,
} from '@dsh-workbench/shared/host';
import { isolatedRoot, libsPrefix, toolchainOpencliDir } from '../foundation/paths.js';
import { OPENCLI_NPM_PACKAGE } from '../foundation/paths.js';
import { isolatedOpencliPathOf, opencliPackageDir, opencliPin, toolchainDir } from './opencli-status.js';

export { opencliPackageDir, toolchainDir } from './opencli-status.js';

export { OPENCLI_CATALOG_ENV };

export function toolchainManifestOf(): string {
  return `${JSON.stringify(
    {
      name: 'dsh-workbench-toolchain',
      private: true,
      dependencies: { [OPENCLI_NPM_PACKAGE]: opencliPin() },
    },
    null,
    2,
  )}\n`;
}

export function toolchainNpmrcOf(): string {
  const override = process.env[OPENCLI_REGISTRY_ENV]?.trim();
  const asked = override === undefined || override === '' ? DEFAULT_NPM_REGISTRY : override;
  const registry = asked.endsWith('/') ? asked : `${asked}/`;
  return `${OPENCLI_NPM_PACKAGE.split('/')[0]}:registry=${registry}\n`;
}

export function opencliBuiltAt(projectDir: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(projectDir, '.ready.json'), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const at = (parsed as Record<string, unknown>)['at'];
    return typeof at === 'string' && at.trim() !== '' ? at.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function cliCatalogPath(): string {
  const override = process.env[OPENCLI_CATALOG_ENV]?.trim();
  return override === undefined || override === ''
    ? join(toolchainOpencliDir(), 'cli-manifest.json')
    : override;
}

export function isolatedCommand(): string {
  return isolatedOpencliPathOf() ?? '';
}

export { libsPrefix } from '../foundation/paths.js';

export { libInstallCommand } from '../foundation/install.js';

export function libDir(name: string): string {
  return join(libsPrefix(), 'node_modules', name);
}

export function pnpmIsolationFlags(): string {
  return (
    `--config.cache-dir=${quoteShellArg(join(isolatedRoot(), 'pnpm-cache'))} ` +
    `--config.state-dir=${quoteShellArg(join(isolatedRoot(), 'pnpm-state'))}`
  );
}

export function isolatedInstallCommand(dir: string = toolchainDir()): string {
  const pnpm = process.env.DSH_WB_PNPM?.trim() || 'pnpm';
  return `${pnpm} add --dir ${quoteShellArg(dir)} ${OPENCLI_NPM_PACKAGE}@${opencliPin()} ${pnpmIsolationFlags()} --allow-build=${OPENCLI_NPM_PACKAGE} --save-exact --config.update-notifier=false`;
}

export function isolatedPnpmInstallCommand(
  pnpmCjs: string,
  dir: string = toolchainDir(),
): string {
  return (
    `node ${quoteShellArg(pnpmCjs)} add --dir ${quoteShellArg(dir)} ` +
    `${OPENCLI_NPM_PACKAGE}@${opencliPin()} ` +
    `${pnpmIsolationFlags()} --allow-build=${OPENCLI_NPM_PACKAGE} --save-exact --config.update-notifier=false`
  );
}

export { isolatedHome, isolatedRoot, libsBinDir, npmCacheDir, toolchainOpencliDir, vendorPeerLink, vendorPluginsDir, vendorPrefix } from '../foundation/paths.js';
export { OPENCLI_NPM_PACKAGE } from '../foundation/paths.js';
