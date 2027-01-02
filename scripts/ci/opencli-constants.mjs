import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import semver from 'semver';

const JSON_FILE = fileURLToPath(new URL('./opencli-constants.json', import.meta.url));
const MODULE_TOOLS_JSON_FILE = fileURLToPath(
  new URL('../../packages/module-tools/src/contract/opencli-constants.json', import.meta.url),
);
const IDENTITY_URL = new URL('../../packages/adapter-runtime/src/foundation/opencli-identity.ts', import.meta.url);
const EXTENSION_BACKGROUND = new URL(
  '../../packages/adapter-runtime/vendor/browser-extension/dist/background.js',
  import.meta.url,
);

export function comparatorSetsOf(range) {
  const spec = String(range ?? '').trim();
  if (spec === '') return null;
  if (semver.validRange(spec) === null) return null;
  const parsed = new semver.Range(spec);
  return parsed.set.map((set) =>
    set.map((item) => ({
      operator: item.operator,
      ...(item.semver !== undefined && item.semver.version !== undefined
        ? { version: item.semver.version }
        : {}),
    })),
  );
}

export async function ownerConstants() {
  const identity = await import(IDENTITY_URL.href);
  const extension = readFileSync(EXTENSION_BACKGROUND, 'utf8');
  const extensionCompatRange = /compatRange:\s*"([^"]+)"/u.exec(extension)?.[1] ?? '';
  return {
    packageName: identity.OPENCLI_NPM_PACKAGE,
    catalogEnv: identity.OPENCLI_CATALOG_ENV,
    pin: identity.OPENCLI_PIN,
    supportedRange: identity.OPENCLI_SUPPORTED_RANGE,
    supportedSets: comparatorSetsOf(identity.OPENCLI_SUPPORTED_RANGE),
    extensionCompatRange,
    extensionCompatSets: comparatorSetsOf(extensionCompatRange),
  };
}

export function jsonOf(constants) {
  return `${JSON.stringify(constants, null, 2)}\n`;
}

async function main() {
  const constants = await ownerConstants();
  const text = jsonOf(constants);
  if (process.argv.includes('--check')) {
    const current = readFileSync(JSON_FILE, 'utf8');
    const moduleTools = readFileSync(MODULE_TOOLS_JSON_FILE, 'utf8');
    if (current !== text || moduleTools !== text) {
      console.error('✖ opencli 常量生成物与 owner 源不一致；跑 node scripts/ci/opencli-constants.mjs 重新生成');
      process.exitCode = 1;
      return;
    }
    console.log('✔ opencli 常量与 owner 源一致');
    return;
  }
  writeFileSync(JSON_FILE, text);
  writeFileSync(MODULE_TOOLS_JSON_FILE, text);
  console.log('✔ 已写 scripts/ci/opencli-constants.json 与 packages/module-tools/src/contract/opencli-constants.json');
}

const invoked = process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (invoked) await main();
