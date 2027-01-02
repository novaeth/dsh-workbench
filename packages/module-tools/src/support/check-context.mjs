import { WORKSPACE_ROOT_ENV } from '@dsh-workbench/shared/contract/conventions';
import { readJsonObject } from '@dsh-workbench/shared/host-internal/runtime';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOptions } from './options.mjs';

const OPENCLI_CATALOG_ENV = String(
  readJsonObject(new URL('../contract/opencli-constants.json', import.meta.url))?.catalogEnv,
);

const CHECK_OPTIONS = { values: ['--file', '--tokens', '--root', '--opencli-catalog'] };

const DEFAULT_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

export function checkEnvFrom(env = process.env) {
  const root = typeof env[WORKSPACE_ROOT_ENV] === 'string' && env[WORKSPACE_ROOT_ENV] !== '' ? env[WORKSPACE_ROOT_ENV] : DEFAULT_ROOT;
  const catalog = typeof env[OPENCLI_CATALOG_ENV] === 'string' ? env[OPENCLI_CATALOG_ENV].trim() : '';
  return { root: resolve(root), opencliCatalog: catalog === '' ? undefined : catalog };
}

export function createCheckContext({ only, args = [], options, env } = {}) {
  const parsed = options ?? parseOptions(args, CHECK_OPTIONS);
  const base = env ?? checkEnvFrom();
  const root = resolve(parsed.value('--root') ?? base.root);
  const catalogFlag = parsed.value('--opencli-catalog');
  const opencliCatalog = catalogFlag ?? base.opencliCatalog;
  return {
    only: typeof only === 'string' && only !== '' ? only : undefined,
    flags: parsed.tokens,
    options: parsed,
    env: {
      root,
      opencliRoot: join(root, 'opencli'),
      ...(opencliCatalog === undefined ? {} : { opencliCatalog }),
    },
  };
}

export function flagOf(context, flag) {
  return context?.options?.value(flag);
}

export function isOnly(context, name) {
  return typeof name === 'string' && context?.only === name;
}

export function checkEnvOf(context) {
  return context?.env ?? checkEnvFrom();
}
