import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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

function scriptKindOf(fileName) {
  if (/\.(?:tsx|jsx)$/.test(fileName)) return ts.ScriptKind.TSX;
  if (/\.(?:js|mjs|cjs)$/.test(fileName)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function allTypeOnly(elements) {
  return elements.length > 0 && elements.every((element) => element.isTypeOnly === true);
}

function importClauseTypeOnly(clause) {
  if (clause === undefined) return false;
  if (clause.isTypeOnly === true) return true;
  if (clause.name !== undefined) return false;
  const bindings = clause.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings) && allTypeOnly(bindings.elements);
}

function exportTypeOnly(node) {
  if (node.isTypeOnly === true) return true;
  const clause = node.exportClause;
  return clause !== undefined && ts.isNamedExports(clause) && allTypeOnly(clause.elements);
}

function literalArgumentOf(node) {
  const argument = node.arguments[0];
  return argument !== undefined && ts.isStringLiteral(argument) ? argument.text : undefined;
}

export function concreteAdapterSpecOf(spec) {
  return CONCRETE_ADAPTER.test(spec);
}

export function adapterImportsOf(fileName, text) {
  const sourceFile = ts.createSourceFile(
    String(fileName),
    String(text),
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(String(fileName)),
  );
  const found = [];
  const lineOf = (node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  const add = (node, spec, kind, typeOnly) => {
    found.push({ spec, line: lineOf(node), kind, typeOnly });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, 'static', importClauseTypeOnly(node.importClause));
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, 'static', exportTypeOnly(node));
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const expression = node.moduleReference.expression;
      if (ts.isStringLiteral(expression)) add(node, expression.text, 'require', node.isTypeOnly === true);
    }
    if (ts.isCallExpression(node)) {
      const spec = literalArgumentOf(node);
      if (spec !== undefined) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node, spec, 'dynamic', false);
        else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
          add(node, spec, 'require', false);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function sourceFilesOf(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  const visit = (here) => {
    for (const entry of readdirSync(here).sort()) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = join(here, entry);
      if (statSync(full).isDirectory()) {
        visit(full);
        continue;
      }
      if (!SOURCE.test(entry) || TEST_FILE.test(entry)) continue;
      files.push(full);
    }
  };
  visit(dir);
  return files;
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
    for (const file of sourceFilesOf(join(base, root))) {
      const rel = relative(base, file).split('\\').join('/');
      if (allowed.has(rel)) continue;
      for (const use of adapterImportsOf(file, readFileSync(file, 'utf8'))) {
        if (!concreteAdapterSpecOf(use.spec)) continue;
        findings.push({
          file: rel,
          line: use.line,
          spec: use.spec,
          kind: use.kind,
          typeOnly: use.typeOnly,
        });
      }
    }
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.spec.localeCompare(b.spec));
  return findings;
}
