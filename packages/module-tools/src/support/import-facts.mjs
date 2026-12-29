import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { resolveModuleSpecifier } from './module-specifier.mjs';

export function scriptKindOf(fileName) {
  const name = String(fileName ?? '');
  if (/\.(?:tsx|jsx)$/u.test(name)) return ts.ScriptKind.TSX;
  if (/\.(?:js|mjs|cjs)$/u.test(name)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function specifierNames(bindings, inheritedType) {
  if (bindings === undefined) return [];
  if (ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) {
    return [{ name: bindings.name.text, type: inheritedType }];
  }
  return bindings.elements.map((element) => ({
    name: element.name.text,
    type: inheritedType || element.isTypeOnly === true,
  }));
}

function importClauseNames(clause) {
  const names = [];
  if (clause.name !== undefined) names.push({ name: clause.name.text, type: clause.isTypeOnly === true });
  return names.concat(specifierNames(clause.namedBindings, clause.isTypeOnly === true));
}

function everyElementTypeOnly(elements) {
  return elements.length > 0 && elements.every((element) => element.isTypeOnly === true);
}

function importClauseTypeOnly(clause) {
  if (clause.isTypeOnly === true) return true;
  if (clause.name !== undefined) return false;
  const bindings = clause.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return false;
  return everyElementTypeOnly(bindings.elements);
}

function exportNames(node) {
  return specifierNames(node.exportClause, node.isTypeOnly === true);
}

function exportTypeOnly(node) {
  if (node.isTypeOnly === true) return true;
  const clause = node.exportClause;
  if (clause === undefined || !ts.isNamedExports(clause)) return false;
  return everyElementTypeOnly(clause.elements);
}

function literalArgumentOf(node) {
  const argument = node.arguments[0];
  return argument !== undefined && ts.isStringLiteral(argument) ? argument.text : undefined;
}

export function parseSourceOf(source, fileName) {
  const sourceFile = ts.createSourceFile(
    String(fileName),
    String(source ?? ''),
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(fileName),
  );
  const lineOf = (node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  return { sourceFile, lineOf };
}

export function importsOf(source, options = {}) {
  const text = String(source ?? '');
  const fileName = options.fileName ?? 'source.tsx';
  const forms = options.forms === undefined ? undefined : new Set(options.forms);
  const { sourceFile, lineOf } = parseSourceOf(text, fileName);
  const imports = [];
  const push = (node, specifier, form, typeOnly, names) => {
    if (forms !== undefined && !forms.has(form)) return;
    imports.push({ specifier, form, typeOnly, names, line: lineOf(node) });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (node.importClause === undefined) {
        push(node, node.moduleSpecifier.text, 'side-effect', false, []);
      } else {
        push(
          node,
          node.moduleSpecifier.text,
          'import',
          importClauseTypeOnly(node.importClause),
          importClauseNames(node.importClause),
        );
      }
    }
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      push(node, node.moduleSpecifier.text, 'export', exportTypeOnly(node), exportNames(node));
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const expression = node.moduleReference.expression;
      if (ts.isStringLiteral(expression)) {
        push(node, expression.text, 'import-equals', node.isTypeOnly === true, []);
      }
    }
    if (ts.isCallExpression(node)) {
      const spec = literalArgumentOf(node);
      if (spec !== undefined) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          push(node, spec, 'dynamic', false, []);
        } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
          push(node, spec, 'require', false, []);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return imports;
}

function existsWithExt(base) {
  const stems = base.endsWith('.js') ? [base, base.slice(0, -3)] : [base];
  for (const stem of stems) {
    for (const candidate of [`${stem}.ts`, `${stem}.tsx`, join(stem, 'index.ts'), join(stem, 'index.tsx')]) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

export function resolveImportSpecifier(specifier, fromFile, options = {}) {
  const clean = String(specifier ?? '').split('?')[0] ?? '';
  let base;
  if (clean.startsWith('@/')) {
    if (options.srcRoot === undefined) return undefined;
    base = join(options.srcRoot, clean.slice(2));
  } else if (clean.startsWith('.')) {
    base = resolve(dirname(fromFile), clean);
  } else {
    return undefined;
  }
  return existsWithExt(base);
}

export function resolveLocal(pkgDir, unit, fromFile, specifier) {
  const text = String(specifier ?? '');
  if (text.startsWith('@/')) {
    const base = resolveModuleSpecifier(text, { srcRoot: join(pkgDir, 'src'), unit });
    return base === undefined ? undefined : existsWithExt(base);
  }
  return resolveImportSpecifier(text, fromFile);
}
