import { join } from 'node:path';
import { DEFAULT_NPM_REGISTRY } from '@dsh-workbench/shared/host-internal/runtime';
import { normalizeRegistry, registryAddressOf } from '@dsh-workbench/shared/host-internal/supply';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { pnpmLinePrefixOf, pnpmOverrideOf } from '@dsh-workbench/shared/host-internal/profile';
import { OPENCLI_REGISTRY_ENV } from '../foundation/opencli-identity.js';
import { opencliCatalogPathOf } from '../foundation/opencli-command-face.js';
import {
  OPENCLI_NPM_PACKAGE,
  isolatedRoot,
  libsPrefix,
} from '../foundation/paths.js';
import { isolatedOpencliPathOf, opencliPin, toolchainDir } from './opencli-status.js';
import { textOrUndefined as textOf } from '@dsh-workbench/shared/host-internal/guards';
import { jsonAt } from './json-file.js';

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
  const parsed = registryAddressOf(asked);
  const registry = parsed.ok ? parsed.address : normalizeRegistry(DEFAULT_NPM_REGISTRY);
  return `${OPENCLI_NPM_PACKAGE.split('/')[0]}:registry=${registry}\n`;
}

export function opencliBuiltAt(projectDir: string): string | undefined {
  return textOf(jsonAt(join(projectDir, '.ready.json'))?.['at']);
}

export function cliCatalogPath(): string {
  return opencliCatalogPathOf();
}

export function isolatedCommand(): string {
  return isolatedOpencliPathOf() ?? '';
}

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
  const pnpm = pnpmLinePrefixOf(pnpmOverrideOf(process.env));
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
