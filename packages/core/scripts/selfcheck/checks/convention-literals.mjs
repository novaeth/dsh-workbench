import { join } from 'node:path';

import { REPO, check, gateSourceFace, read, reportFindings } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 跨包约定字面量只许出现在唯一 owner';

const OWNERS = [
  'packages/shared/src/contract/readme.ts',
  'packages/shared/src/contract/conventions.ts',
  'packages/shared/src/host/workspace/roster.ts',
  'packages/shared/src/i18n/index.ts',
  'packages/adapter-runtime/src/foundation/opencli-identity.ts',
];

const SKIP = /(?:^|\/)scripts\/(?:selfcheck|smoke|desktop-smoke)\//;

function escape(value) {
  return value.replace(/[./]/g, '\\$&');
}

const ASSIGN = (value) => new RegExp(`\\bconst\\s+[A-Z_$][A-Z0-9_$]*\\s*=\\s*['"]${escape(value)}['"]`);
const ENV_MEMBER = (value) => new RegExp(`(?:process\\.env\\.|\\benv\\.)${escape(value)}\\b`);
const ENV_BRACKET = (value) => new RegExp(`\\benv\\[\\s*['"]${escape(value)}['"]`);
const FILE_ARG = (value) => new RegExp(`['"]${escape(value)}['"]`);

const LITERALS = [
  { value: 'DSH_WB_CORE_CLIENT', shapes: ['assign', 'env'] },
  { value: 'DSH_WB_ROOT', shapes: ['assign', 'env'] },
  { value: 'design.json', shapes: ['fileArg'] },
  { value: '@jackwener/opencli', shapes: ['assign', 'fileArg'] },
  { value: 'DSH_WB_OPENCLI_CATALOG', shapes: ['assign', 'env'] },
];

function matchesShape(line, literal) {
  for (const shape of literal.shapes) {
    if (shape === 'assign' && ASSIGN(literal.value).test(line)) return true;
    if (shape === 'env' && (ENV_MEMBER(literal.value).test(line) || ENV_BRACKET(literal.value).test(line))) return true;
    if (shape === 'fileArg' && FILE_ARG(literal.value).test(line) && !line.includes('`')) return true;
  }
  return false;
}

export function literalHits(files) {
  return files
    .filter(({ rel }) => !OWNERS.includes(rel) && !SKIP.test(rel))
    .flatMap(({ rel, text }) =>
      text
        .split('\n')
        .flatMap((line, index) => {
          const hit = LITERALS.find((literal) => matchesShape(line, literal));
          return hit === undefined ? [] : [`${rel}:${index + 1}（${hit.value}）`];
        }),
    );
}

function literalSites() {
  return gateSourceFace()
    .map((rel) => ({ rel, text: read(join(REPO, rel)) }))
    .flatMap((file) => literalHits([file]));
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, literalSites(), '跨包约定字面量只从 shared contract owner 取')),
];
