import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceFilesOf } from '../../packages/module-tools/src/support/files.mjs';
import { importsOf } from '../../packages/module-tools/src/support/import-facts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
export const ADAPTER_USAGE_ROOTS = [
  'packages/core/src',
  'packages/shared/src',
  'packages/module-tools/src',
];
export const ADAPTER_USAGE_ALLOW = ['packages/core/src/app/host.ts'];

const CONCRETE_ADAPTER = /^@dsh-workbench\/(?:adapters-default|adapter-[a-z0-9-]+)(?:\/.*)?$/;
const SOURCE = /\.(?:ts|tsx|mjs|js)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '__tests__']);

function concreteAdapterSpecOf(spec) {
  return CONCRETE_ADAPTER.test(spec);
}

function kindOf(form) {
  if (form === 'dynamic') return 'dynamic';
  if (form === 'require' || form === 'import-equals') return 'require';
  return 'static';
}

export function adapterImportFindingsOf({
  repoRoot = ROOT,
  roots = ADAPTER_USAGE_ROOTS,
  allow = ADAPTER_USAGE_ALLOW,
} = {}) {
  const base = resolve(repoRoot);
  const allowed = new Set(allow);
  const findings = [];
  for (const root of roots) {
    for (const file of sourceFilesOf(join(base, root), { skipDirs: [...SKIP_DIRS], extensions: SOURCE }).filter(
      (file) => !TEST_FILE.test(basename(file)),
    )) {
      const rel = relative(base, file).split('\\').join('/');
      if (allowed.has(rel)) continue;
      for (const use of importsOf(readFileSync(file, 'utf8'), { fileName: file })) {
        if (!concreteAdapterSpecOf(use.specifier)) continue;
        findings.push({
          file: rel,
          line: use.line,
          spec: use.specifier,
          kind: kindOf(use.form),
          typeOnly: use.typeOnly,
        });
      }
    }
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.spec.localeCompare(b.spec));
  return findings;
}
